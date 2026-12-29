"""
URL configuration for GenAI project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/4.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import include, path, re_path
from rest_framework.routers import DefaultRouter
from GenAI_app import views
from GenAI_app import auth_api
from GenAI_app.api import TaskViewSet, api_activity, api_summary, csrf_cookie

api_router = DefaultRouter()
api_router.register('tasks', TaskViewSet, basename='api-task')

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', views.react_home, name='index'),
    path('legacy/', views.index, name='legacy_dashboard'),
    path('ai-assistant/', views.ai_assistant, name='ai_assistant'),
    path('api/csrf/', csrf_cookie, name='api_csrf'),
    path('api/auth/me/', auth_api.current_user, name='api_auth_me'),
    path('api/auth/register/', auth_api.register, name='api_auth_register'),
    path('api/auth/login/', auth_api.session_login, name='api_auth_login'),
    path('api/auth/logout/', auth_api.session_logout, name='api_auth_logout'),
    path('api/auth/password-reset/', auth_api.password_reset_request, name='api_auth_password_reset'),
    path('api/auth/password-reset/confirm/', auth_api.password_reset_confirm, name='api_auth_password_reset_confirm'),
    path('api/auth/password-change/', auth_api.password_change, name='api_auth_password_change'),
    path('api/auth/profile/', auth_api.profile_update, name='api_auth_profile'),
    path('api/summary/', api_summary, name='api_summary'),
    path('api/activity/', api_activity, name='api_activity'),
    path('api/ai/assistant/', views.ai_assistant, name='api_ai_assistant'),
    path('api/', include(api_router.urls)),
    path('add/', views.add_page, name='add_page'),
    path('add_task/', views.add_task, name='add_task'),
    path('update/', views.update_page, name='update_page'),
    path('update_status/', views.update_status, name='update_status'),
    path('delete/<int:task_number>/', views.delete_task, name='delete_task'),
    path('history/<int:task_number>/', views.task_history, name='task_history'),
    re_path(r'^app(?:/.*)?$', views.react_app, name='react_app'),
]
