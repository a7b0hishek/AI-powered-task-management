# Taskflow AI Workspace

Taskflow AI Workspace is a Django and React application for tracking project
tasks, monitoring budget health, reviewing activity, and receiving AI-powered
recommendations through Groq. Django owns the API, authentication, and data;
React, TypeScript, and Vite provide the workspace interface.

The application uses a simple RAG status model:

- **Green**: less than 80% of the original budget is spent.
- **Amber**: 80% or more of the original budget is spent.
- **Red**: the spent budget is greater than the original budget.

Status is recalculated automatically whenever a task is created, updated, or
the dashboard is loaded. Deadlines remain available for task context and
filtering, but budget usage controls the RAG status.

## Features

- Dashboard with summary cards for task count, status, deadlines, and budgets.
- Search by task name or description.
- Filters for status and deadline.
- Add, update, and delete tasks.
- Automatic budget-based status with animated status indicators.
- AI recommendations, risks, and recommended actions.
- Natural-language AI assistant that can:
  - Answer questions about your tasks.
  - Create tasks.
  - Update task details and budgets.
  - Delete tasks only after confirmation.
- Task update history.
- Session-based sign-in, registration, logout, password reset, profile editing,
  and password changes.
- Private per-user tasks, budgets, analytics, activity, and AI context.
- Empty workspaces for newly registered users.
- Explicit ownership migration for assigning previously unowned tasks to a
  selected active administrator.
- SQLite for local development.
- PostgreSQL support through `DATABASE_URL`.
- Production security settings and WhiteNoise static files.
- Gunicorn deployment configuration.

## Screenshots

### Login Dashboard

![Login Dashboard] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/0d6dff5d-3ad7-41a0-8e89-4ae96faa170b" />
)

### Create task

![Create task] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/12f4e94e-8760-4e06-865d-45a6ec0055b7" />
)

### Dashboard overview

![AI Task Manager dashboard] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/c4df2fe9-1379-47a3-aed0-01a410fd28c5" />
)

### AI assistant and task workspace

![AI assistant and task cards] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/e7f0abad-c33b-4c63-b2d0-c36e943bfe2c" />
)

### Task cards and budget statuses

![Task cards with budget status] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/4d0421a7-c30c-4e21-be6d-e741a95e0283" />
)

### Update task form

![Update task form] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/1c1f303d-bb1d-4bd0-b481-b9c5fe0e68b9" />
)

### Update task form with status Activity guidance

![Task update status guidance] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/4985bcfc-4a72-45fa-b2c5-f7ec93b1e6c0" />
)

### Dashboard task list

![Dashboard task list] (<img width="1440" height="900" alt="image" src="https://github.com/user-attachments/assets/1a9e140e-f464-4d15-8a60-ebfd8d5b5131" />
)

## Technology stack

- Python
- Django
- React
- Vite
- Tailwind CSS
- shadcn/ui component conventions
- React Router
- Axios
- Lucide React
- SQLite for local development
- PostgreSQL for production
- LangChain
- Groq API
- `langchain-groq`
- Pydantic
- WhiteNoise
- Gunicorn

## Project structure

```text
.
├── frontend/                 # React, Vite, Tailwind CSS, shadcn-style UI
├── GenAI_app/
│   ├── migrations/
│   ├── management/commands/assign_legacy_tasks.py
│   ├── api.py
│   ├── auth_api.py
│   ├── static/GenAI_app/styles.css
│   ├── templates/
│   ├── forms.py
│   ├── helpers.py
│   ├── models.py
│   ├── tests.py
│   └── views.py
├── RAG_app/
│   ├── manage.py
│   └── system_config/
│       ├── settings.py
│       ├── urls.py
│       └── wsgi.py
├── .env.example
├── Procfile
├── gunicorn.conf.py
└── requirements.txt
```

## Local setup

### 1. Create a virtual environment

```bash
python3 -m venv .venv
source .venv/bin/activate
```

On Windows:

```powershell
.venv\Scripts\activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Configure environment variables

Copy the example environment file:

```bash
cp .env.example .env
```

At minimum, set the Groq key:

```env
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=openai/gpt-oss-20b
```

The key is read by Django from the repository-root `.env` file and is never
sent to React. `GROQ_MODEL` is optional; the default is
`openai/gpt-oss-20b`. Never commit `.env` or expose API keys in source code.

Password reset uses Django's email backend. Local development defaults to the
console backend; reset URLs point to the Vite app. For production, configure
`EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`,
`EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS` or `EMAIL_USE_SSL`, `DEFAULT_FROM_EMAIL`,
and `PASSWORD_RESET_BASE_URL` in the environment. The reset endpoint always
returns the same response whether or not the email matches an account.

### 4. Apply migrations

Because `manage.py` is inside `RAG_app`, run Django commands from the
repository root with `PYTHONPATH=.`:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py migrate
```

### 5. Start the development server

```bash
DJANGO_DEBUG=True PYTHONPATH=. .venv/bin/python RAG_app/manage.py runserver 127.0.0.1:8000
```

The React workspace requires a session login at `/app/login`. New registrations
receive an empty private workspace. The retained Django interface at
`/legacy/` and all task, activity, analytics, and AI APIs require authentication
and only return records owned by the signed-in user. The Django admin remains
available at `/admin/` for administrative access.

### Current local database ownership

The existing local SQLite database was backed up before the ownership
migration. The migration preserved its 8 tasks and 3 task-history records.
Those 8 tasks have been assigned to the explicitly selected active superuser;
all 3 history entries remain attached to their original tasks.
There are no unassigned tasks or pending legacy ownership markers in the
current local database. New registrations still start with empty workspaces.

For a fresh database or when you intentionally need another administrator,
create the account interactively. Enter credentials only at the terminal
prompts:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py createsuperuser
```

If a newly applied ownership migration captured unassigned legacy tasks, use
the exact username of the chosen active superuser to assign only those rows:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py assign_legacy_tasks --username YOUR_ADMIN_USERNAME
```

The command only accepts an active superuser and does not touch tasks created
after the ownership migration.

### 6. Run the React frontend

Keep Django running in the first terminal. In a second terminal, from the
repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open [http://127.0.0.1:5173/app/login](http://127.0.0.1:5173/app/login). If port 5173 is
already occupied, Vite selects the next free port (for example 5174). Vite
proxies `/api/` requests to Django on `127.0.0.1:8000`, so the browser uses the
CSRF-protected backend and the existing database. The original Django UI stays
available at [http://127.0.0.1:8000/legacy/](http://127.0.0.1:8000/legacy/).

To build the React app for Django/WhiteNoise, from the repository root run:

```bash
cd frontend
npm ci
npm run build
```

Then open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). Django redirects
the main route to the built React app at `/app/`. The build is written to
`GenAI_app/static/react/`; the original dashboard stays available at
`/legacy/` and the existing task forms and history routes remain available.

## API and authentication

The React app uses the existing Django models and database through these JSON
routes:

- `GET /api/tasks/` supports `q`, `status`, and `deadline` filters.
- `POST /api/tasks/`, `GET/PATCH/DELETE /api/tasks/<task_number>/` manage tasks.
- `GET /api/tasks/<task_number>/history/` returns the existing audit trail.
- `GET /api/activity/` returns the latest recorded task changes.
- `POST /api/tasks/<task_number>/recommendation/` uses the existing Groq
  integration and cache.
- `POST /api/ai/assistant/` preserves the existing natural-language assistant.
- `GET /api/summary/` returns budget, status, and deadline totals.
- `GET /api/csrf/` initializes the CSRF cookie used by browser writes.
- `GET /api/auth/me/` returns the current signed-in user or `null`.
- `POST /api/auth/register/`, `/api/auth/login/`, and `/api/auth/logout/`
  create and manage Django sessions.
- `POST /api/auth/password-reset/` requests a reset email;
  `POST /api/auth/password-reset/confirm/` validates its one-time token.
- `POST /api/auth/password-change/` changes the current user's password.
- `PATCH /api/auth/profile/` updates the current user's profile details.

Task, history, summary, activity, and AI endpoints require an authenticated
Django session and scope queries and AI prompts to that user. Writes, including
login and registration, require a valid CSRF cookie and `X-CSRFToken` header.
Session cookies are HttpOnly and SameSite Lax; secure cookies are enabled
outside DEBUG. Password reset responses do not reveal whether an email belongs
to an account.

CORS is limited to the local Vite origins in development. For a separately
hosted frontend, set `FRONTEND_ORIGINS` to comma-separated exact origins,
including the scheme (for example `https://tasks.example.com`). Same-origin
deployments do not need a CORS allowlist entry. Keep `DJANGO_ALLOWED_HOSTS` and
`CSRF_TRUSTED_ORIGINS` aligned with the real deployment host.

## Workspace interface

The React workspace supports a light/dark theme, a collapsible desktop sidebar,
mobile bottom navigation, live task search with `Ctrl+K` or `⌘K`, budget and
deadline filters, and board/table views. Board lanes are read-only because the
application derives RAG status from budget usage. The assistant orb and charts
load only when their dashboard sections are mounted. Choose Effects off,
Balanced visuals, or High visuals in the sidebar; the OS reduced-motion setting
is respected. High visuals add a deferred bloom effect to the 3D orb.

The attention menu shows counts from the signed-in user's task data. The
activity panel displays that user's recorded task history; no separate
notification service is required.

## Using the AI assistant

Use the AI Assistant panel on the dashboard to ask questions or request
changes in natural language.

Examples:

```text
How many red tasks do I have?
Which task has the highest budget?
What is the status of task 3?
Update task 3 spent budget to 8500.
Rename task 2 to Launch campaign.
```

To create a task, provide the required values:

```text
Add a task called Website redesign with a budget of 10000,
starting 2027-01-01 and deadline 2027-02-01.
```

Delete requests require an explicit confirmation. The assistant will ask for
confirmation before removing a task.

## Testing and checks

Run the application test suite:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py test GenAI_app
```

Run Django checks:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py check
```

Build the React production bundle:

```bash
cd frontend
npm ci
npm run build
cd ..
```

## Production deployment

Copy `.env.example` to `.env` and configure production values:

```env
DJANGO_SECRET_KEY=replace-with-a-long-random-secret
DJANGO_DEBUG=False
DJANGO_ALLOWED_HOSTS=your-domain.com
CSRF_TRUSTED_ORIGINS=https://your-domain.com
SECURE_SSL_REDIRECT=True
SECURE_HSTS_SECONDS=31536000
GROQ_API_KEY=your-groq-api-key
DATABASE_URL=postgresql://user:password@host:5432/taskmanager
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_HOST_USER=your-smtp-user
EMAIL_HOST_PASSWORD=your-smtp-password
EMAIL_USE_TLS=True
EMAIL_USE_SSL=False
DEFAULT_FROM_EMAIL=Taskflow <no-reply@example.com>
PASSWORD_RESET_BASE_URL=https://your-domain.com/app/reset-password
```

When `DATABASE_URL` is not set, local SQLite is used. Do not use SQLite for a
multi-process production deployment.

For Render, use these commands from the repository root:

```bash
# Build command
cd frontend && npm ci && npm run build && cd .. && pip install -r requirements.txt && PYTHONPATH=. python RAG_app/manage.py collectstatic --noinput && PYTHONPATH=. python RAG_app/manage.py migrate

# Start command
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application --bind 0.0.0.0:$PORT
```

Prepare the production database and static files:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py migrate
PYTHONPATH=. .venv/bin/python RAG_app/manage.py collectstatic --noinput
PYTHONPATH=. .venv/bin/python RAG_app/manage.py check --deploy
```

Run with Gunicorn:

```bash
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application -c gunicorn.conf.py
```

For hosting platforms that provide a `PORT` environment variable:

```bash
PYTHONPATH=. gunicorn --chdir RAG_app system_config.wsgi:application --bind 0.0.0.0:$PORT
```

Create an administrator for Django admin:

```bash
PYTHONPATH=. .venv/bin/python RAG_app/manage.py createsuperuser
```

## Security notes

- Keep `.env` outside version control.
- Use a long, unique production `DJANGO_SECRET_KEY`.
- Set `DJANGO_DEBUG=False` in production.
- Restrict `DJANGO_ALLOWED_HOSTS` to the real hostnames.
- Configure `CSRF_TRUSTED_ORIGINS` with full HTTPS origins.
- Rotate the Groq key if it has ever been exposed.
- Task and AI data endpoints require a signed-in user and enforce ownership in
  backend querysets and AI context.
- New registrations receive empty workspaces; legacy rows are never assigned
  automatically to a registrant.
- Use the explicit legacy assignment command only after selecting an active
  superuser. It only assigns rows captured as unowned by the migration.
- Keep email credentials, Groq keys, and Django secrets in the deployment
  environment rather than in the repository.
