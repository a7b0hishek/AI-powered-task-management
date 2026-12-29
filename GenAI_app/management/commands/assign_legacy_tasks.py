from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from GenAI_app.models import LegacyOwnership, Task


class Command(BaseCommand):
    help = 'Assign only tasks captured by the ownership migration to an explicitly named superuser.'

    def add_arguments(self, parser):
        parser.add_argument('--username', required=True, help='The exact username entered during createsuperuser.')

    @transaction.atomic
    def handle(self, *args, **options):
        username = options['username']
        User = get_user_model()
        admin = User.objects.select_for_update().filter(username=username, is_active=True, is_superuser=True).first()
        if admin is None:
            raise CommandError('The selected active superuser was not found. No tasks were changed.')
        pending = list(
            LegacyOwnership.objects.select_for_update()
            .filter(task__owner__isnull=True)
            .values_list('task_id', flat=True)
        )
        if not pending:
            self.stdout.write(self.style.WARNING('No unassigned legacy tasks are pending.'))
            return
        Task.objects.filter(pk__in=pending, owner__isnull=True).update(owner=admin)
        LegacyOwnership.objects.filter(task_id__in=pending).delete()
        self.stdout.write(self.style.SUCCESS(f'Assigned {len(pending)} legacy task(s) to the explicitly selected superuser.'))
