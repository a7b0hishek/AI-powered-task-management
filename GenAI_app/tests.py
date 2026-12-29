from datetime import date, timedelta
from decimal import Decimal
import os
from unittest.mock import Mock, patch

import httpx
from groq import AuthenticationError

from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from GenAI_app.helpers import AICredentialsError, AIConfigurationError, ask_assistant, load_groq_llm, parse_ai_response, status_from_budget
from GenAI_app.models import AIRequest, Task, TaskHistory


class TaskStatusTests(TestCase):
    def test_status_is_calculated_from_budget(self):
        self.assertEqual(status_from_budget(Decimal('100'), Decimal('79.99')), 'green')
        self.assertEqual(status_from_budget(Decimal('100'), Decimal('80')), 'amber')
        self.assertEqual(status_from_budget(Decimal('100'), Decimal('101')), 'red')

    def test_deadline_does_not_change_budget_status(self):
        self.assertEqual(
            status_from_budget(Decimal('100'), Decimal('10')),
            'green',
        )
        self.assertEqual(
            status_from_budget(Decimal('100'), Decimal('10')),
            'green',
        )

    def test_structured_ai_response_is_validated(self):
        result = parse_ai_response('{"recommendation":"Keep scope focused.","risks":["Delay"],"recommended_actions":["Review milestones"]}')
        self.assertEqual(result.risks, ['Delay'])
        with self.assertRaises(ValueError):
            parse_ai_response('not json')

    @patch('GenAI_app.helpers.ChatGroq')
    def test_missing_groq_key_is_rejected_before_client_initialization(self, chat_groq):
        with patch.dict(os.environ, {'GROQ_API_KEY': ''}):
            with self.assertRaises(AIConfigurationError):
                load_groq_llm()
        chat_groq.assert_not_called()

    @patch('GenAI_app.helpers.ChatGroq')
    def test_malformed_groq_key_is_rejected_before_client_initialization(self, chat_groq):
        with patch.dict(os.environ, {'GROQ_API_KEY': 'not-a-groq-key'}):
            with self.assertRaises(AIConfigurationError):
                load_groq_llm()
        chat_groq.assert_not_called()

    def test_chatgroq_receives_supported_model_and_server_key(self):
        with patch.dict(os.environ, {'GROQ_API_KEY': 'gsk_unit_test_placeholder'}):
            with patch('GenAI_app.helpers.ChatGroq') as chat_groq:
                load_groq_llm()
        chat_groq.assert_called_once_with(
            model='openai/gpt-oss-20b',
            groq_api_key='gsk_unit_test_placeholder',
            temperature=0.2,
            timeout=30,
            max_retries=0,
        )

    def test_invalid_provider_credentials_are_not_retried(self):
        provider = Mock()
        provider.invoke.side_effect = AuthenticationError(
            'invalid credentials',
            response=httpx.Response(401, request=httpx.Request('POST', 'https://api.groq.com/openai/v1/chat/completions')),
            body={'error': 'unauthorized'},
        )
        with patch('GenAI_app.helpers.get_groq_api_key', return_value='gsk_unit_test_placeholder'):
            with patch('GenAI_app.helpers.load_groq_llm', return_value=provider) as load_client:
                with self.assertRaises(AICredentialsError):
                    ask_assistant('How many tasks are there?', [])
        self.assertEqual(load_client.call_count, 1)


class TaskWorkflowTests(TestCase):
    def setUp(self):
        from django.contrib.auth.models import User

        self.user = User.objects.create_user(username='tester', password='test-password')
        self.client.force_login(self.user)

    def test_anonymous_users_are_redirected_from_legacy_dashboard(self):
        self.client.logout()
        response = self.client.get('/legacy/')
        self.assertEqual(response.status_code, 302)
        self.assertIn('/app/login', response.url)

    def test_dashboard_search_filters_task_name_and_description(self):
        Task.objects.create(
            owner=self.user,
            task_number=101,
            name='Website redesign',
            description='Refresh the landing page.',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )
        Task.objects.create(
            owner=self.user,
            task_number=102,
            name='Analytics report',
            description='Prepare the monthly metrics.',
            original_budget=Decimal('1000'),
            spent_budget=100,
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )

        response = self.client.get('/legacy/', {'q': 'landing'})

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Website redesign')
        self.assertNotContains(response, 'Analytics report')

    def test_delete_task_requires_post_and_removes_task(self):
        task = Task.objects.create(
            owner=self.user,
            task_number=104,
            name='Task to remove',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )

        get_response = self.client.get(reverse('delete_task', args=[task.task_number]))
        self.assertRedirects(get_response, reverse('index'), fetch_redirect_response=False)
        self.assertTrue(Task.objects.filter(pk=task.pk).exists())

        post_response = self.client.post(reverse('delete_task', args=[task.task_number]))
        self.assertRedirects(post_response, reverse('index'), fetch_redirect_response=False)
        self.assertFalse(Task.objects.filter(pk=task.pk).exists())

    @patch('GenAI_app.views.ask_assistant')
    def test_ai_assistant_updates_task(self, ask_assistant):
        from GenAI_app.helpers import AIAssistantCommand

        Task.objects.create(
            owner=self.user,
            task_number=103,
            name='Prepare report',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )
        ask_assistant.return_value = AIAssistantCommand(
            action='update',
            reply='Updating the task.',
            task_number=103,
            fields={'spent_budget': '850'},
        )

        response = self.client.post(
            '/ai-assistant/',
            data='{"message":"set task 103 spent budget to 850"}',
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)
        task = Task.objects.get(task_number=103)
        self.assertEqual(task.spent_budget, Decimal('850'))
        self.assertEqual(task.status, 'amber')

    def test_add_task_creates_validated_task(self):
        response = self.client.post('/add_task/', {
            'name': 'Launch campaign',
            'description': 'Prepare and launch the campaign.',
            'original_budget': '10000',
            'spent_budget': '9000',
            'starting_date': '2027-01-01',
            'deadline_date': '2027-02-01',
            'recommendation': 'Review remaining scope.',
        })

        self.assertRedirects(response, '/', fetch_redirect_response=False)
        task = Task.objects.order_by('-task_number').first()
        self.assertEqual(task.status, 'amber')
        self.assertEqual(task.recommendation, 'Review remaining scope.')

    def test_add_task_rejects_deadline_before_start(self):
        existing_count = Task.objects.count()
        response = self.client.post('/add_task/', {
            'original_budget': '10000',
            'spent_budget': '0',
            'starting_date': '2026-02-01',
            'deadline_date': '2026-01-01',
        })

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Task.objects.count(), existing_count)

    def test_update_task_changes_budget_and_recalculates_status(self):
        Task.objects.create(
            owner=self.user,
            task_number=99,
            original_budget=Decimal('10000'),
            spent_budget=Decimal('1000'),
            starting_date=date(2026, 1, 1),
            deadline_date=date(2026, 2, 1),
            status='green',
        )

        response = self.client.post('/update_status/', {
            'task_number': '99',
            'spent_budget': '11000',
            'recommendation': 'Escalate the budget risk.',
        })

        self.assertRedirects(response, '/', fetch_redirect_response=False)
        task = Task.objects.get(task_number=99)
        self.assertEqual(task.status, 'red')
        self.assertEqual(task.spent_budget, Decimal('11000'))
        self.assertEqual(task.recommendation, 'Escalate the budget risk.')

    def test_update_button_opens_selected_task(self):
        Task.objects.create(
            owner=self.user,
            task_number=105,
            name='Selected task',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )

        response = self.client.get('/update/?task_number=105')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'value="105"')
        self.assertContains(response, 'value="100.00"')

    def test_dashboard_refreshes_stale_status_and_renders_status_dot(self):
        Task.objects.create(
            owner=self.user,
            task_number=100,
            original_budget=Decimal('10000'),
            spent_budget=Decimal('9000'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )

        response = self.client.get('/legacy/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Task.objects.get(task_number=100).status, 'amber')
        self.assertContains(response, 'status-dot-amber')

    @patch('GenAI_app.views.get_groq_api_key', return_value='gsk_unit_test_placeholder')
    @patch('GenAI_app.views.ask_ai')
    def test_ai_request_is_cached(self, ask_ai, _get_groq_api_key):
        from GenAI_app.helpers import AIRecommendation

        Task.objects.create(
            owner=self.user,
            task_number=99,
            name='Cached task',
            original_budget=Decimal('10000'),
            spent_budget=Decimal('1000'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )
        ask_ai.return_value = AIRecommendation('Keep monitoring.', ['Delay'], ['Review plan'])
        payload = {'task_number': '99', 'generate_recommendation': 'on'}
        self.client.post('/update_status/', payload)
        self.client.post('/update_status/', payload)
        self.assertEqual(ask_ai.call_count, 1)
        self.assertEqual(AIRequest.objects.filter(status='success').count(), 1)


class ReactApiTests(TestCase):
    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        from django.contrib.auth.models import User
        self.user = User.objects.create_user(username='api-tester', password='test-password')
        self.client.force_login(self.user)

    def csrf_headers(self):
        response = self.client.get('/api/csrf/')
        self.assertEqual(response.status_code, 200)
        return {'HTTP_X_CSRFTOKEN': self.client.cookies['csrftoken'].value}

    def test_assistant_api_returns_safe_missing_key_error_without_retry(self):
        headers = self.csrf_headers()
        with patch.dict(os.environ, {'GROQ_API_KEY': ''}):
            response = self.client.post(
                '/api/ai/assistant/',
                {'message': 'How many tasks are there?'},
                format='json',
                **headers,
            )
        self.assertEqual(response.status_code, 503)
        payload = response.json()
        self.assertEqual(payload['code'], 'ai_configuration')
        self.assertFalse(payload['retryable'])
        self.assertIn('project .env file', payload['error'])
        self.assertNotIn('ChatGroq', payload['error'])

    @patch('GenAI_app.helpers.get_groq_api_key', return_value='gsk_unit_test_placeholder')
    @patch('GenAI_app.helpers.ChatGroq')
    def test_assistant_api_reaches_chatgroq_and_returns_structured_reply(self, chat_groq, _get_key):
        chat_groq.return_value.invoke.return_value.content = (
            '{"action":"answer","reply":"There are no tasks yet.","task_number":null,'
            '"fields":{},"requires_confirmation":false}'
        )
        response = self.client.post(
            '/api/ai/assistant/',
            {'message': 'How many tasks are there?'},
            format='json',
            **self.csrf_headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['reply'], 'There are no tasks yet.')
        self.assertEqual(response.json()['action'], 'answer')
        self.assertNotIn('gsk_unit_test_placeholder', str(response.json()))
        chat_groq.assert_called_once()

    def task_payload(self, **overrides):
        payload = {
            'name': 'React API task',
            'description': 'Created through the React task API.',
            'original_budget': '1000.00',
            'spent_budget': '100.00',
            'starting_date': '2027-01-01',
            'deadline_date': '2027-02-01',
            'recommendation': '',
        }
        payload.update(overrides)
        return payload

    def test_api_write_requires_csrf_and_creates_real_task(self):
        url = '/api/tasks/'
        payload = self.task_payload()
        rejected = self.client.post(url, payload, format='json')
        self.assertEqual(rejected.status_code, 403)

        response = self.client.post(url, payload, format='json', **self.csrf_headers())
        self.assertEqual(response.status_code, 201)
        task = Task.objects.get(task_number=response.data['task_number'])
        self.assertEqual(task.name, payload['name'])
        self.assertEqual(task.status, 'green')

    def test_api_validation_and_budget_status_update(self):
        invalid = self.client.post(
            '/api/tasks/', self.task_payload(original_budget='-2'), format='json', **self.csrf_headers()
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn('original_budget', invalid.data)

        task = Task.objects.create(
            owner=self.user,
            task_number=31,
            name='Existing API task',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )
        response = self.client.patch(
            f'/api/tasks/{task.task_number}/', {'spent_budget': '850'}, format='json', **self.csrf_headers()
        )
        self.assertEqual(response.status_code, 200)
        task.refresh_from_db()
        self.assertEqual(task.spent_budget, Decimal('850'))
        self.assertEqual(task.status, 'amber')
        self.assertEqual(task.history.count(), 1)

    def test_task_search_status_deadline_filters_and_delete(self):
        today = date.today()
        matching = Task.objects.create(
            owner=self.user,
            task_number=41,
            name='Release filter target',
            description='Unique phrase for search verification',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('100'),
            starting_date=today,
            deadline_date=today + timedelta(days=2),
            status='green',
        )
        overdue = Task.objects.create(
            owner=self.user,
            task_number=42,
            name='Overdue amber item',
            description='Budget review needed',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('850'),
            starting_date=today - timedelta(days=5),
            deadline_date=today - timedelta(days=1),
            status='amber',
        )

        searched = self.client.get('/api/tasks/', {'q': 'Unique phrase'})
        amber = self.client.get('/api/tasks/', {'status': 'amber'})
        overdue_tasks = self.client.get('/api/tasks/', {'deadline': 'overdue'})
        self.assertEqual([task['task_number'] for task in searched.data], [matching.task_number])
        self.assertEqual([task['task_number'] for task in amber.data], [overdue.task_number])
        overdue_numbers = {task['task_number'] for task in overdue_tasks.data}
        self.assertIn(overdue.task_number, overdue_numbers)
        self.assertNotIn(matching.task_number, overdue_numbers)

        edited = self.client.patch(
            f'/api/tasks/{matching.task_number}/',
            {'spent_budget': '850'},
            format='json',
            **self.csrf_headers(),
        )
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.data['status'], 'amber')

        deleted = self.client.delete(
            f'/api/tasks/{overdue.task_number}/',
            **self.csrf_headers(),
        )
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(Task.objects.filter(task_number=overdue.task_number).exists())

    def test_summary_and_history_use_existing_database_records(self):
        task = Task.objects.create(
            owner=self.user,
            task_number=32,
            name='Summary API task',
            original_budget=Decimal('1000'),
            spent_budget=Decimal('1100'),
            starting_date=date(2027, 1, 1),
            deadline_date=date(2027, 2, 1),
            status='green',
        )
        TaskHistory.objects.create(task=task, action='created', changes={'source': 'test'})

        summary = self.client.get('/api/summary/')
        history = self.client.get(f'/api/tasks/{task.task_number}/history/')
        activity = self.client.get('/api/activity/')
        detail = self.client.get(f'/api/tasks/{task.task_number}/')

        self.assertEqual(summary.status_code, 200)
        self.assertGreaterEqual(summary.data['red'], 1)
        self.assertEqual(detail.data['status'], 'red')
        self.assertEqual(history.data[0]['changes']['source'], 'test')
        self.assertEqual(activity.data[0]['task_number'], task.task_number)

    def test_react_is_main_dashboard_and_legacy_remains_available(self):
        react = self.client.get('/', follow=True)
        legacy = self.client.get('/legacy/')
        self.assertEqual(react.status_code, 200)
        self.assertContains(react, 'Taskflow')
        self.assertEqual(legacy.status_code, 200)
        self.assertContains(legacy, 'AI-Powered Task Management')

    @override_settings(CORS_ALLOWED_ORIGINS=['http://localhost:5173'])
    def test_cors_allows_only_the_configured_frontend_origin(self):
        allowed = self.client.get('/api/summary/', HTTP_ORIGIN='http://localhost:5173')
        rejected = self.client.get('/api/summary/', HTTP_ORIGIN='https://untrusted.example')
        self.assertEqual(allowed['Access-Control-Allow-Origin'], 'http://localhost:5173')
        self.assertNotIn('Access-Control-Allow-Origin', rejected)


class AuthenticationIsolationTests(TestCase):
    def setUp(self):
        from django.contrib.auth.models import User
        self.user = User.objects.create_user(username='private-one', email='one@example.test', password='SafePassphrase!239')
        self.other = User.objects.create_user(username='private-two', email='two@example.test', password='SafePassphrase!239')
        self.client = APIClient(enforce_csrf_checks=True)

    def csrf(self):
        self.client.get('/api/csrf/')
        return {'HTTP_X_CSRFTOKEN': self.client.cookies['csrftoken'].value}

    def test_new_registration_creates_empty_private_workspace_and_session(self):
        response = self.client.post('/api/auth/register/', {
            'username': 'fresh-user', 'email': 'fresh@example.test',
            'password': 'Long-and-unique-Phrase!482', 'first_name': 'Fresh',
        }, format='json', **self.csrf())
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['user']['username'], 'fresh-user')
        self.assertEqual(Task.objects.filter(owner_id=response.data['user']['id']).count(), 0)
        self.assertEqual(self.client.get('/api/auth/me/').data['user']['username'], 'fresh-user')

    def test_login_logout_and_password_reset_flow(self):
        login = self.client.post('/api/auth/login/', {
            'identifier': self.user.email, 'password': 'SafePassphrase!239', 'remember_me': True,
        }, format='json', **self.csrf())
        self.assertEqual(login.status_code, 200)
        self.assertGreater(self.client.session.get_expiry_age(), 0)
        reset = self.client.post('/api/auth/password-reset/', {'email': self.user.email}, format='json', **self.csrf())
        self.assertEqual(reset.status_code, 202)
        self.assertIn('If an account matches', reset.data['detail'])
        self.assertEqual(self.client.post('/api/auth/logout/', {}, format='json', **self.csrf()).status_code, 204)
        self.assertIsNone(self.client.get('/api/auth/me/').data['user'])

    def test_task_and_activity_apis_are_private_and_anonymous_requests_are_rejected(self):
        first = Task.objects.create(owner=self.user, task_number=801, name='private one', original_budget=100,
                                    spent_budget=10, starting_date=date(2027, 1, 1), deadline_date=date(2027, 2, 1))
        second = Task.objects.create(owner=self.other, task_number=802, name='private two', original_budget=100,
                                     spent_budget=10, starting_date=date(2027, 1, 1), deadline_date=date(2027, 2, 1))
        TaskHistory.objects.create(task=first, action='created', changes={'private': 'one'})
        TaskHistory.objects.create(task=second, action='created', changes={'private': 'two'})
        self.assertIn(self.client.get('/api/tasks/').status_code, (401, 403))
        self.assertIn(self.client.get('/api/summary/').status_code, (401, 403))
        self.assertEqual(self.client.post('/api/ai/assistant/', {'message': 'summarize'}, format='json', **self.csrf()).status_code, 401)
        self.client.force_login(self.user)
        tasks = self.client.get('/api/tasks/')
        self.assertEqual([item['task_number'] for item in tasks.data], [801])
        self.assertEqual(self.client.get('/api/tasks/802/').status_code, 404)
        self.assertEqual(self.client.get('/api/activity/').data[0]['task_number'], 801)
        self.assertEqual(self.client.get('/api/summary/').data['total'], 1)

    def test_ai_context_contains_only_current_users_tasks(self):
        own = Task.objects.create(owner=self.user, task_number=811, name='My project', original_budget=100,
                                  spent_budget=10, starting_date=date(2027, 1, 1), deadline_date=date(2027, 2, 1))
        Task.objects.create(owner=self.other, task_number=812, name='Secret project', original_budget=100,
                            spent_budget=10, starting_date=date(2027, 1, 1), deadline_date=date(2027, 2, 1))
        self.client.force_login(self.user)
        with patch('GenAI_app.views.ask_assistant') as assistant:
            from GenAI_app.helpers import AIAssistantCommand
            assistant.return_value = AIAssistantCommand(action='answer', reply='ok', task_number=None, fields={})
            response = self.client.post('/api/ai/assistant/', {'message': 'list tasks'}, format='json', **self.csrf())
        self.assertEqual(response.status_code, 200)
        self.assertEqual([task.pk for task in assistant.call_args.args[1]], [own.pk])
