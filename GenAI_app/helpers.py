import os
import re
import json
import logging
import time
from dataclasses import dataclass

from groq import APIConnectionError, APIStatusError, APITimeoutError, AuthenticationError, RateLimitError
from langchain_groq import ChatGroq
from pydantic.v1 import ValidationError

logger = logging.getLogger(__name__)


class AIServiceError(RuntimeError):
    code = 'ai_unavailable'
    status_code = 503
    retryable = True
    user_message = 'The AI service is temporarily unavailable. Please try again shortly.'


class AIConfigurationError(AIServiceError):
    code = 'ai_configuration'
    retryable = False
    user_message = 'The AI service is not configured correctly. Check the Groq settings in the project .env file and restart Django.'


class AICredentialsError(AIServiceError):
    code = 'ai_credentials'
    retryable = False
    user_message = 'The Groq credentials were rejected. Check GROQ_API_KEY in the project .env file and restart Django.'


class AIRateLimitError(AIServiceError):
    code = 'ai_rate_limited'
    status_code = 429
    user_message = 'The AI service is busy right now. Please wait a moment and retry.'


class AIRequestTimeoutError(AIServiceError):
    code = 'ai_timeout'
    status_code = 504
    user_message = 'The AI service took too long to respond. Please retry in a moment.'


class AIResponseError(AIServiceError):
    code = 'ai_invalid_response'
    status_code = 502
    user_message = 'The AI service could not prepare a valid response. Please retry or rephrase your request.'


_SECRET_LOG_PATTERN = re.compile(r'(?i)(gsk_[A-Za-z0-9_-]+|(?:api[_-]?key|authorization)\s*[:=]\s*[^\s,;]+)')


def _log_provider_error(operation, attempt, error):
    """Record useful provider diagnostics while masking API credentials."""
    detail = _SECRET_LOG_PATTERN.sub('[REDACTED]', str(error))[:500]
    status_code = getattr(error, 'status_code', None)
    logger.warning(
        'Groq %s attempt=%s error_type=%s status=%s detail=%s',
        operation, attempt, type(error).__name__, status_code, detail,
    )


def get_groq_api_key():
    key = os.environ.get('GROQ_API_KEY', '').strip()
    if not key:
        raise AIConfigurationError('GROQ_API_KEY is missing.')
    if not key.startswith('gsk_'):
        raise AIConfigurationError('GROQ_API_KEY has an unexpected format.')
    return key


@dataclass(frozen=True)
class AIRecommendation:
    recommendation: str
    risks: list[str]
    recommended_actions: list[str]
    attempts: int = 1


@dataclass(frozen=True)
class AIAssistantCommand:
    action: str
    reply: str
    task_number: int | None = None
    fields: dict = None
    requires_confirmation: bool = False


def parse_ai_response(content):
    """Parse and validate the model's structured JSON response."""
    text = content.strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text, flags=re.IGNORECASE)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        raise ValueError('Groq returned invalid JSON.') from error
    recommendation = data.get('recommendation')
    risks = data.get('risks')
    actions = data.get('recommended_actions')
    if not isinstance(recommendation, str) or not recommendation.strip():
        raise ValueError('Groq response is missing a recommendation.')
    if not isinstance(risks, list) or not all(isinstance(item, str) for item in risks):
        raise ValueError('Groq response contains invalid risks.')
    if not isinstance(actions, list) or not all(isinstance(item, str) for item in actions):
        raise ValueError('Groq response contains invalid recommended actions.')
    return AIRecommendation(recommendation.strip(), risks, actions)


def status_from_budget(original_budget, spent_budget):
    """Return an automatic RAG status based only on budget usage."""
    original = float(original_budget)
    spent = float(spent_budget)
    if original <= 0 or spent > original:
        return 'red'
    if spent >= original * 0.8:
        return 'amber'
    return 'green'


def load_groq_llm(model=None, temperature=0.2):
    '''
    Initialize and load the Groq language model for processing requests.

    Parameters:
        model: The Groq model.
        temperature (float): controls the randomness of the model's output. min-max is 0.0-1.0.

    Returns:
        An instance of the Groq language model ready for use.
    '''
    api_key = get_groq_api_key()
    configured_model = model or os.environ.get('GROQ_MODEL', 'openai/gpt-oss-20b').strip()
    if not configured_model:
        raise AIConfigurationError('GROQ_MODEL is empty.')
    return ChatGroq(
        model=configured_model,
        groq_api_key=api_key,
        temperature=temperature,
        timeout=30,
        max_retries=0,
    )


def _invoke_groq(prompt, parse_response, operation):
    """Call Groq with bounded retries for transient failures only."""
    last_error = None
    for attempt in range(1, 4):
        try:
            response = load_groq_llm().invoke(prompt)
            content = response.content if hasattr(response, 'content') else str(response)
            return parse_response(content), attempt
        except AIServiceError:
            # Missing or malformed local credentials are configuration failures,
            # so they never enter a provider retry loop.
            raise
        except AuthenticationError as error:
            _log_provider_error(operation, attempt, error)
            raise AICredentialsError('Groq rejected the configured credentials.') from error
        except RateLimitError as error:
            last_error = error
            _log_provider_error(operation, attempt, error)
            if attempt < 3:
                time.sleep(0.5 * attempt)
                continue
            raise AIRateLimitError('Groq rate limit reached.') from error
        except APITimeoutError as error:
            last_error = error
            _log_provider_error(operation, attempt, error)
            if attempt < 3:
                time.sleep(0.5 * attempt)
                continue
            raise AIRequestTimeoutError('Groq timed out.') from error
        except APIConnectionError as error:
            last_error = error
            _log_provider_error(operation, attempt, error)
            if attempt < 3:
                time.sleep(0.5 * attempt)
                continue
            raise AIServiceError('Groq could not be reached.') from error
        except APIStatusError as error:
            _log_provider_error(operation, attempt, error)
            if error.status_code in (401, 403):
                raise AICredentialsError('Groq rejected the configured credentials.') from error
            if error.status_code == 429:
                if attempt < 3:
                    time.sleep(0.5 * attempt)
                    continue
                raise AIRateLimitError('Groq rate limit reached.') from error
            if error.status_code >= 500:
                last_error = error
                if attempt < 3:
                    time.sleep(0.5 * attempt)
                    continue
                raise AIServiceError('Groq is unavailable.') from error
            if error.status_code in (400, 404):
                raise AIConfigurationError('Groq rejected the configured model or request settings.') from error
            raise AIServiceError('Groq rejected the request.') from error
        except ValidationError as error:
            _log_provider_error(operation, attempt, error)
            raise AIConfigurationError('Groq client settings are invalid.') from error
        except (ValueError, TypeError, json.JSONDecodeError) as error:
            last_error = error
            _log_provider_error(operation, attempt, error)
            if attempt < 3:
                time.sleep(0.25 * attempt)
                continue
            raise AIResponseError('Groq returned invalid structured output.') from error
        except (TimeoutError, ConnectionError) as error:
            last_error = error
            _log_provider_error(operation, attempt, error)
            if attempt < 3:
                time.sleep(0.5 * attempt)
                continue
            raise AIRequestTimeoutError('Groq request timed out or lost connection.') from error
    raise AIServiceError(f'{operation} failed after retries: {type(last_error).__name__ if last_error else "unknown error"}.')

def ask_ai(task_number, original_budget, spent_budget, starting_date, deadline_date, date):
    '''
    Processes project management data and prompts a Groq language model for task RAG status and expert recommendations.

    Parameters:
        task_number (int): The identifier of the task. In the csv sample, task_number is 1:5.
        original_budget (float): The original budget allocated for the task.
        spent_budget (float): The amount of budget spent on the task.
        starting_date (str): The starting date of the task.
        deadline_date (str): The deadline date for completing the task.
        date (str): Today's date.

    Returns:
        A tuple containing task number, status RAG color, and the AI expert recommendation response.
    '''
    prompt = f'''Return only valid JSON with exactly these keys:
{{"recommendation": "string", "risks": ["string"], "recommended_actions": ["string"]}}
You are a project management expert. Analyze task {task_number}.
Original budget: {original_budget}; spent budget: {spent_budget};
starting date: {starting_date}; deadline: {deadline_date}; today: {date}.
Give a concise recommendation, the main risks, and practical recommended actions.'''
    parsed, attempts = _invoke_groq(prompt, parse_ai_response, 'recommendation')
    return AIRecommendation(parsed.recommendation, parsed.risks, parsed.recommended_actions, attempts)


def ask_assistant(message, tasks):
    """Translate a natural-language task request into a validated command."""
    task_context = [
        {
            'task_number': task.task_number,
            'name': task.name,
            'description': task.description,
            'original_budget': str(task.original_budget),
            'spent_budget': str(task.spent_budget),
            'starting_date': str(task.starting_date),
            'deadline_date': str(task.deadline_date),
            'status': task.status,
        }
        for task in tasks
    ]
    prompt = f"""You are the task manager assistant. Return only valid JSON with exactly these keys:
{{"action":"answer|create|update|delete","reply":"string","task_number":null,"fields":{{}},"requires_confirmation":false}}
User request: {message}
Tasks: {json.dumps(task_context)}
Rules:
- Use answer for questions or when the request is unclear.
- Use create for a new task and put provided values in fields.
- Use update for changing an existing task; identify task_number and put only changed values in fields.
- Use delete only when the user clearly asks to delete a task; set requires_confirmation true.
- Never invent missing dates, budgets, or task numbers. Ask for missing required create information in reply.
- For task questions, answer using the supplied task data."""
    def parse_command(content):
        text = content.strip()
        if text.startswith('```'):
            text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text, flags=re.IGNORECASE)
        data = json.loads(text)
        action = data.get('action')
        if action not in {'answer', 'create', 'update', 'delete'}:
            raise ValueError('Assistant returned an invalid action.')
        fields = data.get('fields') or {}
        if not isinstance(fields, dict) or not isinstance(data.get('reply'), str):
            raise ValueError('Assistant returned an invalid command.')
        task_number = data.get('task_number')
        return AIAssistantCommand(
            action=action,
            reply=data['reply'].strip(),
            task_number=int(task_number) if task_number is not None else None,
            fields=fields,
            requires_confirmation=bool(data.get('requires_confirmation')),
        )

    command, _ = _invoke_groq(prompt, parse_command, 'assistant')
    return command
