# AI Task Manager — Project Status

## Current status

The application is a working Django-based task manager with a React/Vite
dashboard served by Django. Task creation, updates, deletion, search, history,
AI assistant APIs, and production deployment configuration are implemented.

Session authentication and per-user workspace isolation are now implemented.
The built-in Django `auth.User` remains the user model. The ownership migration
has been applied after saving a protected backup outside the repository. It preserved all 8
tasks and 3 history rows; the tasks are marked pending explicit legacy
ownership and remain inaccessible to normal accounts until assignment. The
user explicitly selected an active superuser; all 8 legacy tasks
have now been assigned to that account. All 3 history rows remain connected
to their original tasks and are visible only through that owner.

The source workspace is a file export without `.git` metadata. Git integration
uses the existing repository checkout; `.gitignore` excludes `.env`, local
databases, and generated files while allowing the placeholder-only
`.env.example`.

## Status-document maintenance

Update this file after every project change that affects application behavior,
the UI, data models, AI integration, deployment configuration, tests, or
documentation. Each update should record the current implementation state,
important decisions, validation results, and any remaining limitations. Keep
this document aligned with the codebase and avoid documenting obsolete
workflows.

Latest local validation:

- Python 3.14.7 and Node.js 24.14.0 with npm 11.9.0.
- Python virtual environment and all declared frontend dependencies are
  present; `pip check` and `npm ls --depth=0` passed.
- Django system checks: passed.
- Database: local SQLite; migrations applied and no pending migrations.
- Application test suite: **29 tests passed**, including registration, session
  lifecycle, task ownership, and cross-user task/activity/AI context isolation.
- Django system check and `makemigrations --check --dry-run`: passed.
- `collectstatic --noinput`: passed after the React production build.
- Frontend production build (`npm run build`): passed; Vite reports a large
  assistant-orb chunk (about 918 kB before gzip).
- `collectstatic --noinput`: completed successfully.
- Django dashboard routes `/app/overview`, `/app/tasks`, `/app/board`, and
  `/app/activity`: all returned HTTP 200.
- Vite dashboard routes and its proxied `/api/summary/` endpoint: all returned
  HTTP 200.
- No browser automation/console tool is available in this workspace; the four
  navigation routes were inspected in React Router and verified over HTTP.
- Current local development servers: Django on port 8000 and Vite on port
  5174. Port 5173 was already occupied by a Node process and was left running.
- HTTP checks returned 200 for Django `/app/login`, Vite `/app/login`, Django
  `/api/auth/me/`, and Vite's proxied `/api/csrf/`.
- Final ownership check: 8 tasks owned by the selected superuser, 0 ownerless tasks, 3
  history rows owned transitively through those tasks, and 0 pending legacy
  markers. No records were deleted.
- README setup instructions now reflect the completed local ownership
  assignment and retain the explicit account-selection flow for a fresh
  database or future pending legacy rows.
- README now documents the React/Vite application, Django session auth, private
  per-user APIs and AI context, password reset mail settings, ownership
  migration behavior, and current verification commands. Obsolete claims that
  the workspace was unauthenticated have been removed.
- The app is running at [http://127.0.0.1:5174/app/login](http://127.0.0.1:5174/app/login).
- The root `.env` is present and Django can read a configured Groq key; its
  value is never recorded here. No live Groq request was sent because the
  assistant request includes stored task context and the user has not
  authorized sending that data.

### Local startup root cause and repair

The effective environment from the existing root `.env` used production
settings while running on localhost: debug mode was off, `example.com` was the
only allowed host, and HTTPS redirection was on. The active Vite server was on
port 5174, which was missing from local CORS origins. The existing `.env` and
database were preserved.

Local settings now append localhost hosts when `DJANGO_DEBUG=True`, disable
HTTPS redirection in debug mode, and merge Vite origins for ports 5173 and
5174 with configured origins. `.env.example` now starts with development-safe
local values and includes a note for production overrides.

`README.md` startup commands now set `DJANGO_DEBUG=True` for local Django and
explain that Vite may choose port 5174 when 5173 is occupied.

## Technology stack

- Python
- Django
- SQLite for local development
- PostgreSQL through `DATABASE_URL` for production
- LangChain `0.2.5`
- `langchain-groq` `0.1.6`
- Groq API
- Pydantic 2.x
- React, TypeScript, and Vite
- Tailwind CSS and shadcn/ui components
- React Router, Axios, and Lucide React
- React Three Fiber for the assistant orb
- WhiteNoise
- Gunicorn
- Django templates for the retained legacy interface and server-rendered pages

## Application features

### Dashboard

- Summary cards for total tasks, green tasks, tasks needing attention,
  overdue tasks, total budget, and spent budget.
- Responsive task cards.
- Search by task name or description.
- Status and deadline filters.
- Budget progress bars.
- Animated status indicators:
  - Green: static green dot.
  - Amber: pulsing amber dot.
  - Red: blinking red dot.
- AI Focus panel for tasks with amber or red status.

### Automatic budget status

Status is calculated from budget usage only:

- **Green:** spent budget is below 80% of the original budget.
- **Amber:** spent budget is at least 80% of the original budget.
- **Red:** spent budget is greater than the original budget.

The calculation is applied when:

- A task is created.
- A task is updated.
- The dashboard is loaded and stale values are detected.
- The AI assistant changes a task budget.

Deadlines are retained for task information and filtering, but they do not
override the budget-based RAG status.

### Task management

- Add tasks with name, description, original budget, spent budget, dates, and
  an optional recommendation.
- Automatic task-number assignment.
- Update the selected task's spent budget and recommendation.
- The dashboard Update link passes the selected task number to the update form.
- The update form pre-fills the selected task's current values.
- Delete tasks with a visible Delete button and browser confirmation.
- Deletion uses a CSRF-protected POST endpoint.
- Additions and updates are stored in `TaskHistory`.

### AI recommendations

Groq is configured in `GenAI_app/helpers.py`:

- Model: `openai/gpt-oss-20b`
- Temperature: `0.2`
- Timeout: 30 seconds
- Up to 3 attempts for recoverable provider or response failures; missing or
  rejected credentials are not retried.
- Environment variable: `GROQ_API_KEY`
- Model can be selected with `GROQ_MODEL`; the key is loaded by Django from
  the project-root `.env` and is never sent to React.
- Rate limits, timeouts, authentication failures, and unavailable-service
  errors are mapped to safe API messages. Detailed provider diagnostics are
  logged with credential redaction.

AI recommendations use validated JSON containing:

```json
{
  "recommendation": "string",
  "risks": ["string"],
  "recommended_actions": ["string"]
}
```

Successful recommendation responses are cached by task inputs. Recommendation
requests are recorded in `AIRequest`, including status, attempts, response
data, and errors.

### AI task assistant

The dashboard includes a natural-language assistant that can:

- Answer questions about the current tasks.
- Create a task when required values are provided.
- Update task name, description, spent budget, or recommendation.
- Recalculate the status after an AI update.
- Delete a task only after an explicit confirmation.

Example requests:

```text
How many red tasks do I have?
Which task has the highest budget?
Update task 3 spent budget to 8500.
Rename task 2 to Launch campaign.
```

The assistant endpoint is:

```text
POST /api/ai/assistant/
```

The React Copilot has request de-duplication, retry actions for recoverable
failures, and idle, processing, responding, and error orb states. The root
`.env` is ignored by Git; `.env.example` contains placeholders only.

### Micro-interactions

- Global search expands into an animated dialog, supports Ctrl/Cmd+K, searches
  live task API data, and supports arrow-key selection, Enter, Escape, and
  focus return.
- Overview, Tasks, Board, and Activity share persistent shell navigation with
  Motion layout-id active pills on desktop and mobile.
- Theme and effects controls use spring press feedback while preserving their
  stored values. Menus animate from the trigger, choose an origin based on
  available space, dismiss on outside click, and support arrow-key navigation.
- New Task and Copilot controls use small spring-based magnetic movement on
  fine pointers only. Task cards use velocity-aware, spring-damped tilt that
  turns off for touch, reduced motion, and Effects Off.
- First-load task, edit-form, and detail skeletons match their content shapes;
  the dashboard data surface transitions into API content without adding an
  artificial delay.
- Task create/edit and AI request buttons show indeterminate loading states,
  duplicate writes are guarded, and existing success/error feedback remains.
- Task deletion requires a 720 ms pointer hold with actual-time fill feedback;
  keyboard activation opens the native confirmation dialog. The existing
  CSRF-protected delete API is unchanged.
- The project has no favorite/bookmark feature or persistence. A liquid-heart
  interaction remains optional until favorites have a persisted model/API.
- Existing `motion` dependencies are reused; no animation package was added.

## Data model

The primary task persistence path is Django ORM with SQLite or PostgreSQL:

- `Task`: task details, budget values, status, recommendations, risks, and
  recommended actions.
- `TaskHistory`: task creation and update audit records.
- `AIRequest`: AI request history and cache records.

The original `GenAI_app/tasks.csv` file is retained only as source data for the
initial migration. New task changes are stored in the database; no runtime
feature reads or writes the CSV file.

## Production configuration

Production settings are environment-driven:

- `DJANGO_SECRET_KEY`
- `DJANGO_DEBUG`
- `DJANGO_ALLOWED_HOSTS`
- `CSRF_TRUSTED_ORIGINS`
- `SECURE_SSL_REDIRECT`
- `SECURE_HSTS_SECONDS`
- `DATABASE_URL`
- `GROQ_API_KEY`
- `DB_CONN_MAX_AGE`
- `LOG_LEVEL`

Local development uses SQLite when `DATABASE_URL` is not set. Production
should use PostgreSQL for multi-process deployments.

WhiteNoise serves compressed static files after `collectstatic`. Gunicorn uses
the corrected WSGI module:

```text
system_config.wsgi:application
```

## Run locally

From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set at least:

```env
GROQ_API_KEY=your-groq-api-key
```

Apply migrations and start Django:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py migrate
PYTHONPATH=. .venv/bin/python RAG_app/manage.py runserver 127.0.0.1:8000
```

If the local `.env` sets production host or HTTPS values, override them for
the development process:

```bash
DJANGO_DEBUG=True PYTHONPATH=. .venv/bin/python RAG_app/manage.py runserver 127.0.0.1:8000
```

For the Vite development frontend, use a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Vite uses port 5173 when available and selects the next free port otherwise.
The Django server serves the built React app when using the production build:

```bash
cd frontend
npm run build
```

Open:

```text
http://127.0.0.1:8000/
```

The Vite development URL is printed by `npm run dev` (currently
`http://127.0.0.1:5174/` in this workspace).

The React workspace and retained Django dashboard require session sign-in.
The built-in `auth.User` model is used. React auth screens include login,
registration, forgot-password and token reset flows. Authenticated users can
edit profile details and change passwords. Session and CSRF cookies use
HttpOnly/SameSite settings; secure cookies are enabled outside DEBUG. Django's
session authentication protects the DRF endpoints, and the AI endpoint checks
the same authenticated session before constructing a prompt. React guards
protect task, board, activity, dashboard and profile routes.

`Task.owner` is nullable to preserve records that cannot yet be attributed.
`LegacyOwnership` snapshots ownerless tasks during the migration; the
`assign_legacy_tasks --username ...` command only assigns those captured rows
to an explicitly named active superuser. Every normal task API, summary,
activity query, legacy task view, and AI context is scoped by owner. New users
start with zero tasks. Password reset responses do not disclose whether an
account exists; production email delivery requires SMTP environment settings.

## Test and deployment commands

Run tests:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py test GenAI_app
```

Run standard checks:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py check
```

Prepare a production deployment:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py migrate
PYTHONPATH=. .venv/bin/python RAG_app/manage.py collectstatic --noinput
PYTHONPATH=. .venv/bin/python RAG_app/manage.py check --deploy
```

Render commands:

```bash
pip install -r requirements.txt && PYTHONPATH=. python RAG_app/manage.py collectstatic --noinput && PYTHONPATH=. python RAG_app/manage.py migrate
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application --bind 0.0.0.0:$PORT
```

Run Gunicorn:

```bash
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application -c gunicorn.conf.py
```

For hosting platforms that provide `PORT`:

```bash
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application --bind 0.0.0.0:$PORT
```

## Important security notes

- Never commit `.env`.
- Never document or print the real Groq API key.
- Use a long, unique production `DJANGO_SECRET_KEY`.
- Set `DJANGO_DEBUG=False` in production.
- Restrict `DJANGO_ALLOWED_HOSTS` to the real domain.
- Configure full HTTPS values in `CSRF_TRUSTED_ORIGINS`.
- Rotate credentials if they have been exposed.

## Main implementation files

- [GenAI_app/models.py](GenAI_app/models.py): database models.
- [GenAI_app/forms.py](GenAI_app/forms.py): task validation.
- [GenAI_app/helpers.py](GenAI_app/helpers.py): budget status and Groq logic.
- [GenAI_app/views.py](GenAI_app/views.py): dashboard and task workflows.
- [GenAI_app/templates/index.html](GenAI_app/templates/index.html): dashboard UI.
- [GenAI_app/static/GenAI_app/styles.css](GenAI_app/static/GenAI_app/styles.css): theme and responsive styles.
- [RAG_app/system_config/settings.py](RAG_app/system_config/settings.py): environment and deployment settings.
- [RAG_app/system_config/wsgi.py](RAG_app/system_config/wsgi.py): Gunicorn entry point.
- [README.md](README.md): setup, usage, screenshots, and deployment guide.

## Cleanup record

Removed the obsolete Pandas-based CSV write helper and its dependency. The
database-backed Django models are now the only runtime persistence path. The
legacy CSV is retained because the historical data migration depends on it.
Removed unused deadline parameters from the budget-status helper and corrected
the update-form guidance to match the current fields.
