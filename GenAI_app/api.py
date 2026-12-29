import datetime
import hashlib
import json
import logging
from decimal import Decimal

from django.db.models import Count, F, Q, Sum
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from GenAI_app.helpers import AIConfigurationError, AIServiceError, ask_ai, get_groq_api_key, status_from_budget
from GenAI_app.models import AIRequest, Task, TaskHistory

logger = logging.getLogger(__name__)


def calculated_status_query(value):
    """A database filter matching status_from_budget for task list filters."""
    if value == Task.STATUS_GREEN:
        return Q(original_budget__gt=0) & Q(spent_budget__lt=F('original_budget') * Decimal('0.8'))
    if value == Task.STATUS_AMBER:
        return (
            Q(original_budget__gt=0)
            & Q(spent_budget__gte=F('original_budget') * Decimal('0.8'))
            & Q(spent_budget__lte=F('original_budget'))
        )
    return Q(original_budget__lte=0) | Q(spent_budget__gt=F('original_budget'))


class TaskSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    budget_percent = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = (
            'task_number', 'name', 'description', 'original_budget', 'spent_budget',
            'starting_date', 'deadline_date', 'status', 'recommendation', 'risks',
            'recommended_actions', 'budget_percent', 'created_at', 'updated_at',
        )
        read_only_fields = ('task_number', 'status', 'risks', 'recommended_actions', 'created_at', 'updated_at')

    def get_status(self, task):
        return status_from_budget(task.original_budget, task.spent_budget)

    def get_budget_percent(self, task):
        if not task.original_budget:
            return 0
        return min(100, round(float(task.spent_budget / task.original_budget * 100), 1))

    def validate_original_budget(self, value):
        if value <= 0:
            raise serializers.ValidationError('Original budget must be greater than zero.')
        return value

    def validate_spent_budget(self, value):
        if value < 0:
            raise serializers.ValidationError('Spent budget cannot be negative.')
        return value

    def validate(self, attrs):
        starting = attrs.get('starting_date', getattr(self.instance, 'starting_date', None))
        deadline = attrs.get('deadline_date', getattr(self.instance, 'deadline_date', None))
        if starting and deadline and deadline < starting:
            raise serializers.ValidationError({'deadline_date': 'Deadline date cannot be before the starting date.'})
        return attrs

    def create(self, validated_data):
        validated_data['task_number'] = (
            Task.objects.order_by('-task_number').values_list('task_number', flat=True).first() or 0
        ) + 1
        task = Task(**validated_data, owner=self.context['request'].user)
        task.status = status_from_budget(task.original_budget, task.spent_budget)
        task.save()
        TaskHistory.objects.create(task=task, action='created', changes={'name': task.name, 'source': 'react_api'})
        return task

    def update(self, instance, validated_data):
        before = {
            'name': instance.name,
            'description': instance.description,
            'spent_budget': str(instance.spent_budget),
            'recommendation': instance.recommendation,
            'status': instance.status,
        }
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.status = status_from_budget(instance.original_budget, instance.spent_budget)
        instance.save()
        TaskHistory.objects.create(
            task=instance,
            action='updated',
            changes={
                'source': 'react_api',
                'before': before,
                'after': {
                    'name': instance.name,
                    'description': instance.description,
                    'spent_budget': str(instance.spent_budget),
                    'recommendation': instance.recommendation,
                    'status': instance.status,
                },
            },
        )
        return instance


class TaskHistorySerializer(serializers.ModelSerializer):
    task_number = serializers.ReadOnlyField(source='task.task_number')
    task_name = serializers.ReadOnlyField(source='task.name')

    class Meta:
        model = TaskHistory
        fields = ('id', 'task_number', 'task_name', 'action', 'changes', 'created_at')


@method_decorator(csrf_protect, name='dispatch')
class TaskViewSet(viewsets.ModelViewSet):
    serializer_class = TaskSerializer
    permission_classes = (IsAuthenticated,)
    lookup_field = 'task_number'
    lookup_value_regex = r'\d+'

    def get_queryset(self):
        tasks = Task.objects.filter(owner=self.request.user)
        query = self.request.query_params.get('q', '').strip()
        selected_status = self.request.query_params.get('status', '').strip().lower()
        deadline = self.request.query_params.get('deadline', '').strip()
        if query:
            tasks = tasks.filter(Q(name__icontains=query) | Q(description__icontains=query))
        if selected_status in {Task.STATUS_GREEN, Task.STATUS_AMBER, Task.STATUS_RED}:
            tasks = tasks.filter(calculated_status_query(selected_status))
        today = datetime.date.today()
        if deadline == 'overdue':
            tasks = tasks.filter(deadline_date__lt=today)
        elif deadline == 'upcoming':
            tasks = tasks.filter(deadline_date__gte=today, deadline_date__lte=today + datetime.timedelta(days=7))
        return tasks.order_by('task_number')

    @action(detail=True, methods=('get',), url_path='history')
    def history(self, request, task_number=None):
        task = self.get_object()
        records = TaskHistorySerializer(task.history.all(), many=True)
        return Response(records.data)

    @action(detail=True, methods=('post',), url_path='recommendation')
    def recommendation(self, request, task_number=None):
        task = self.get_object()
        try:
            get_groq_api_key()
        except AIConfigurationError as error:
            logger.warning('Recommendation API configuration failure code=%s', error.code)
            return Response({'detail': error.user_message, 'code': error.code, 'retryable': False}, status=error.status_code)

        request_data = {
            'task': task.task_number,
            'original_budget': str(task.original_budget),
            'spent_budget': str(task.spent_budget),
            'starting_date': str(task.starting_date),
            'deadline_date': str(task.deadline_date),
            'date': str(datetime.date.today()),
        }
        request_hash = hashlib.sha256(json.dumps(request_data, sort_keys=True).encode()).hexdigest()
        cached = AIRequest.objects.filter(task=task, request_hash=request_hash, status=AIRequest.STATUS_SUCCESS).first()
        if cached:
            result = cached.response
        else:
            try:
                generated = ask_ai(
                    task_number=task.task_number,
                    original_budget=task.original_budget,
                    spent_budget=task.spent_budget,
                    starting_date=task.starting_date,
                    deadline_date=task.deadline_date,
                    date=datetime.date.today(),
                )
                result = {
                    'recommendation': generated.recommendation,
                    'risks': generated.risks,
                    'recommended_actions': generated.recommended_actions,
                }
                AIRequest.objects.create(
                    task=task, request_hash=request_hash, status=AIRequest.STATUS_SUCCESS,
                    response=result, attempts=generated.attempts,
                )
            except AIServiceError as error:
                logger.warning('Recommendation API AI failure code=%s status=%s retryable=%s', error.code, error.status_code, error.retryable)
                AIRequest.objects.create(
                    task=task, request_hash=request_hash, status=AIRequest.STATUS_FAILED,
                    error=str(error), attempts=3,
                )
                return Response({'detail': error.user_message, 'code': error.code, 'retryable': error.retryable}, status=error.status_code)
            except (RuntimeError, ValueError) as error:
                logger.error('Recommendation API application failure type=%s', type(error).__name__)
                AIRequest.objects.create(
                    task=task, request_hash=request_hash, status=AIRequest.STATUS_FAILED,
                    error=type(error).__name__, attempts=1,
                )
                return Response({'detail': 'Recommendation generation failed. Please try again.', 'code': 'ai_request_failed', 'retryable': False}, status=status.HTTP_502_BAD_GATEWAY)

        before = {'recommendation': task.recommendation, 'risks': task.risks, 'recommended_actions': task.recommended_actions}
        task.recommendation = result['recommendation']
        task.risks = result['risks']
        task.recommended_actions = result['recommended_actions']
        task.save(update_fields=('recommendation', 'risks', 'recommended_actions', 'updated_at'))
        TaskHistory.objects.create(
            task=task, action='updated',
            changes={'source': 'react_api', 'before': before, 'after': result},
        )
        return Response(TaskSerializer(task).data)


@ensure_csrf_cookie
def csrf_cookie(request):
    return JsonResponse({'csrfToken': get_token(request)})


@api_view(('GET',))
@permission_classes((IsAuthenticated,))
@csrf_protect
def api_summary(request):
    today = datetime.date.today()
    green = calculated_status_query(Task.STATUS_GREEN)
    amber = calculated_status_query(Task.STATUS_AMBER)
    red = calculated_status_query(Task.STATUS_RED)
    summary = Task.objects.filter(owner=request.user).aggregate(
        total=Count('id'),
        green=Count('id', filter=green),
        amber=Count('id', filter=amber),
        red=Count('id', filter=red),
        budget=Sum('original_budget'),
        spent=Sum('spent_budget'),
        overdue=Count('id', filter=Q(deadline_date__lt=today)),
    )
    summary['attention'] = (summary['amber'] or 0) + (summary['red'] or 0)
    summary['budget'] = str(summary['budget'] or Decimal('0.00'))
    summary['spent'] = str(summary['spent'] or Decimal('0.00'))
    return Response(summary)


@api_view(('GET',))
@permission_classes((IsAuthenticated,))
def api_activity(request):
    events = TaskHistory.objects.filter(task__owner=request.user).select_related('task').order_by('-created_at')[:12]
    return Response(TaskHistorySerializer(events, many=True).data)
