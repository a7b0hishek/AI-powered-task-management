import hashlib
import hmac
import logging
import math
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.core.mail import EmailMessage
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from GenAI_app.models import LoginThrottle

logger = logging.getLogger(__name__)
User = get_user_model()
LOGIN_LIMIT = 5
LOGIN_WINDOW = timedelta(minutes=15)
LOGIN_LOCKOUT = timedelta(minutes=15)


def serialize_user(user):
    return {
        'id': user.pk,
        'username': user.get_username(),
        'email': user.email,
        'first_name': user.first_name,
        'last_name': user.last_name,
        'is_staff': bool(user.is_staff),
        'display_name': user.get_full_name().strip() or user.get_username(),
    }


def _client_address(request):
    # REMOTE_ADDR is used intentionally; client-supplied forwarding headers are
    # not trustworthy unless a deployment explicitly normalizes them upstream.
    return request.META.get('REMOTE_ADDR', 'unknown')[:64]


def _throttle_fingerprint(identifier, address):
    normalized = f'{identifier.strip().casefold()}|{address}'
    return hmac.new(settings.SECRET_KEY.encode(), normalized.encode(), hashlib.sha256).hexdigest()


def _throttle_state(fingerprint):
    now = timezone.now()
    with transaction.atomic():
        record, _ = LoginThrottle.objects.select_for_update().get_or_create(
            fingerprint=fingerprint,
            defaults={'window_started_at': now},
        )
        if record.blocked_until and record.blocked_until > now:
            return max(1, math.ceil((record.blocked_until - now).total_seconds()))
        if record.blocked_until or now - record.window_started_at >= LOGIN_WINDOW:
            record.attempts = 0
            record.blocked_until = None
            record.window_started_at = now
            record.save(update_fields=('attempts', 'blocked_until', 'window_started_at', 'updated_at'))
        return 0


def _failed_login(fingerprint):
    now = timezone.now()
    with transaction.atomic():
        record, _ = LoginThrottle.objects.select_for_update().get_or_create(
            fingerprint=fingerprint,
            defaults={'window_started_at': now},
        )
        if now - record.window_started_at >= LOGIN_WINDOW:
            record.attempts = 0
            record.window_started_at = now
        record.attempts += 1
        if record.attempts >= LOGIN_LIMIT:
            record.blocked_until = now + LOGIN_LOCKOUT
        record.save(update_fields=('attempts', 'window_started_at', 'blocked_until', 'updated_at'))


def _clear_login_failures(fingerprint):
    LoginThrottle.objects.filter(fingerprint=fingerprint).delete()


@api_view(('GET',))
@permission_classes((AllowAny,))
def current_user(request):
    if not request.user.is_authenticated:
        return Response({'user': None})
    return Response({'user': serialize_user(request.user)})


@api_view(('POST',))
@permission_classes((AllowAny,))
@csrf_protect
def register(request):
    username = str(request.data.get('username', '')).strip()
    email = str(request.data.get('email', '')).strip().lower()
    password = str(request.data.get('password', ''))
    first_name = str(request.data.get('first_name', '')).strip()[:150]
    last_name = str(request.data.get('last_name', '')).strip()[:150]
    if not username or not email or not password or len(username) > 150 or len(email) > 254:
        return Response({'detail': 'Enter a valid username, email, and password.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_email(email)
    except ValidationError:
        return Response({'detail': 'Enter a valid username, email, and password.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(username__iexact=username).exists() or User.objects.filter(email__iexact=email).exists():
        # Do not reveal whether the username or email belongs to another account.
        return Response({'detail': 'Unable to create an account with those details.'}, status=status.HTTP_400_BAD_REQUEST)
    candidate = User(username=username, email=email, first_name=first_name, last_name=last_name)
    try:
        validate_password(password, candidate)
    except ValidationError as error:
        return Response({'detail': list(error.messages)}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
                first_name=first_name,
                last_name=last_name,
            )
    except IntegrityError as error:
        logger.info('Registration rejected error_type=%s', type(error).__name__)
        return Response({'detail': 'Unable to create an account with those details.'}, status=status.HTTP_400_BAD_REQUEST)
    login(request, user)
    request.session.set_expiry(settings.SESSION_COOKIE_AGE)
    return Response({'user': serialize_user(user)}, status=status.HTTP_201_CREATED)


@api_view(('POST',))
@permission_classes((AllowAny,))
@csrf_protect
def session_login(request):
    identifier = str(request.data.get('identifier', request.data.get('username', ''))).strip()
    password = str(request.data.get('password', ''))
    if not identifier or not password:
        return Response({'detail': 'Enter your username or email and password.'}, status=status.HTTP_400_BAD_REQUEST)
    fingerprint = _throttle_fingerprint(identifier, _client_address(request))
    retry_after = _throttle_state(fingerprint)
    if retry_after:
        return Response({'detail': 'Too many sign-in attempts. Wait before trying again.', 'retry_after': retry_after}, status=429, headers={'Retry-After': str(retry_after)})
    username = identifier
    if '@' in identifier:
        matched = User.objects.filter(email__iexact=identifier).order_by('pk').values_list('username', flat=True).first()
        username = matched or identifier
    user = authenticate(request, username=username, password=password)
    if user is None:
        _failed_login(fingerprint)
        return Response({'detail': 'Invalid username/email or password.'}, status=status.HTTP_400_BAD_REQUEST)
    _clear_login_failures(fingerprint)
    login(request, user)
    remember = request.data.get('remember_me') is True
    request.session.set_expiry(settings.SESSION_COOKIE_AGE if remember else 0)
    return Response({'user': serialize_user(user)})


@api_view(('POST',))
@permission_classes((AllowAny,))
@csrf_protect
def session_logout(request):
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(('POST',))
@permission_classes((AllowAny,))
@csrf_protect
def password_reset_request(request):
    email = str(request.data.get('email', '')).strip().lower()
    generic = {'detail': 'If an account matches that email, password reset instructions will be sent.'}
    base_url = settings.PASSWORD_RESET_BASE_URL
    if email and base_url:
        users = User.objects.filter(email__iexact=email, is_active=True)
        for user in users:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_url = f'{base_url}?uid={uid}&token={token}'
            message = (
                f'Hello {user.get_username()},\n\nUse this link to reset your Taskflow password:\n'
                f'{reset_url}\n\nIf you did not request this, you can ignore this email.'
            )
            try:
                EmailMessage('Reset your Taskflow password', message, settings.DEFAULT_FROM_EMAIL, [user.email]).send(fail_silently=True)
            except Exception as error:
                logger.warning('Password reset email failed error_type=%s', type(error).__name__)
    elif not base_url:
        logger.warning('Password reset email is not configured')
    return Response(generic, status=status.HTTP_202_ACCEPTED)


@api_view(('POST',))
@permission_classes((AllowAny,))
@csrf_protect
def password_reset_confirm(request):
    try:
        user_id = force_str(urlsafe_base64_decode(str(request.data.get('uid', ''))))
        user = User.objects.get(pk=user_id, is_active=True)
    except (ValueError, TypeError, OverflowError, User.DoesNotExist):
        return Response({'detail': 'This password reset link is invalid or expired.'}, status=status.HTTP_400_BAD_REQUEST)
    token = str(request.data.get('token', ''))
    password = str(request.data.get('password', ''))
    if not default_token_generator.check_token(user, token):
        return Response({'detail': 'This password reset link is invalid or expired.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_password(password, user)
    except ValidationError as error:
        return Response({'detail': list(error.messages)}, status=status.HTTP_400_BAD_REQUEST)
    user.set_password(password)
    user.save(update_fields=('password',))
    return Response({'detail': 'Password updated. You can now sign in.'})


@api_view(('POST',))
@permission_classes((IsAuthenticated,))
@csrf_protect
def password_change(request):
    old_password = str(request.data.get('old_password', ''))
    new_password = str(request.data.get('new_password', ''))
    if not request.user.check_password(old_password):
        return Response({'detail': 'Current password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_password(new_password, request.user)
    except ValidationError as error:
        return Response({'detail': list(error.messages)}, status=status.HTTP_400_BAD_REQUEST)
    request.user.set_password(new_password)
    request.user.save(update_fields=('password',))
    update_session_auth_hash(request, request.user)
    return Response({'detail': 'Password updated.'})


@api_view(('PATCH',))
@permission_classes((IsAuthenticated,))
@csrf_protect
def profile_update(request):
    user = request.user
    email = str(request.data.get('email', user.email)).strip().lower()
    if not email or len(email) > 254:
        return Response({'detail': 'Enter a valid email address.'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.exclude(pk=user.pk).filter(email__iexact=email).exists():
        return Response({'detail': 'Unable to save those profile details.'}, status=status.HTTP_400_BAD_REQUEST)
    user.email = email
    user.first_name = str(request.data.get('first_name', user.first_name)).strip()[:150]
    user.last_name = str(request.data.get('last_name', user.last_name)).strip()[:150]
    user.save(update_fields=('email', 'first_name', 'last_name'))
    return Response({'user': serialize_user(user)})
