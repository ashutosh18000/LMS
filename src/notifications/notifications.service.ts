import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Portion, Prisma, RequestStatus, Role, SegmentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import {
  MarkAllReadResponseDto,
  MarkReadResponseDto,
  PaginatedNotificationsResponseDto,
  UnreadCountResponseDto,
} from './dto/notification-response.dto';
import { DateUtil } from '../common/utils/date.util';

export interface DecidedSegmentNotificationItem {
  id: string;
  isWfh: boolean;
  startDate: string | Date;
  endDate: string | Date;
  portion: Portion;
  status: SegmentStatus;
  comment?: string | null;
}

export interface DecisionNotificationInput {
  orgId: string;
  requestId: string;
  requestStatus: RequestStatus;
  actorId?: string;
  requester: {
    id: string;
    name: string;
    managerId?: string | null;
  };
  segments: DecidedSegmentNotificationItem[];
}

export interface CancellationNotificationInput {
  orgId: string;
  requestId: string;
  cancelledBy: 'staff' | 'hr' | 'owner';
  actorId?: string;
  requester: {
    id: string;
    name: string;
    role?: Role;
    managerId?: string | null;
  };
  segments: Array<{
    isWfh: boolean;
    startDate: string | Date;
    endDate: string | Date;
    portion: Portion;
  }>;
}

export interface OwnerAutoApprovedNotificationInput {
  orgId: string;
  requestId: string;
  owner: {
    id: string;
    name: string;
  };
  segments: Array<{
    startDate: string | Date;
    endDate: string | Date;
    portion: Portion;
  }>;
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatShortDate(d: string | Date): string {
  const iso = typeof d === 'string' ? d : DateUtil.format(d);
  const [, mStr, dStr] = iso.split('-');
  const monthIdx = parseInt(mStr, 10) - 1;
  const dayNum = parseInt(dStr, 10);
  return `${dayNum} ${SHORT_MONTHS[monthIdx] ?? mStr}`;
}

function formatPortionLabel(portion: Portion): string {
  if (portion === Portion.full) return 'Full Day';
  if (portion === Portion.first_half) return 'First Half';
  return 'Second Half';
}

function buildSanitizedOwnerLeaveSummary(
  ownerName: string,
  verb: 'will be on leave' | 'cancelled leave',
  segments: Array<{ startDate: string | Date; endDate: string | Date; portion: Portion }>,
): { title: string; body: string } {
  const sortedStarts = segments
    .map((s) => (typeof s.startDate === 'string' ? s.startDate : DateUtil.format(s.startDate)))
    .sort();
  const sortedEnds = segments
    .map((s) => (typeof s.endDate === 'string' ? s.endDate : DateUtil.format(s.endDate)))
    .sort();

  const overallStart = sortedStarts[0];
  const overallEnd = sortedEnds[sortedEnds.length - 1];
  const startLabel = formatShortDate(overallStart);
  const endLabel = formatShortDate(overallEnd);

  const title =
    overallStart === overallEnd
      ? `${ownerName} ${verb} on ${startLabel}`
      : `${ownerName} ${verb} from ${startLabel} to ${endLabel}`;

  const bodyLines = segments.map((seg) => {
    const sDate = formatShortDate(seg.startDate);
    const eDate = formatShortDate(seg.endDate);
    const dateRange = sDate === eDate ? sDate : `${sDate} to ${eDate}`;
    return `- ${dateRange} (${formatPortionLabel(seg.portion)})`;
  });

  return { title, body: bodyLines.join('\n') };
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Retrieves paginated notifications strictly scoped to the caller's userId and orgId.
   */
  async getNotifications(
    userId: string,
    orgId: string,
    query: QueryNotificationsDto,
  ): Promise<PaginatedNotificationsResponseDto> {
    const where: Prisma.NotificationWhereInput = {
      userId,
      orgId,
      ...(query.unread ? { readAt: null } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    return {
      items: items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        requestId: n.requestId,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * Returns count of unread notifications for caller.
   */
  async getUnreadCount(userId: string, orgId: string): Promise<UnreadCountResponseDto> {
    const unreadCount = await this.prisma.notification.count({
      where: {
        userId,
        orgId,
        readAt: null,
      },
    });

    return {
      unreadCount,
      count: unreadCount,
    };
  }

  /**
   * Marks a single notification as read if owned by the caller.
   */
  async markAsRead(
    userId: string,
    orgId: string,
    id: string,
  ): Promise<MarkReadResponseDto> {
    const notification = await this.prisma.notification.findFirst({
      where: { id, userId, orgId },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    const now = new Date();
    const updated = await this.prisma.notification.update({
      where: { id },
      data: { readAt: now },
    });

    return {
      message: 'Notification marked as read',
      id: updated.id,
      readAt: updated.readAt!,
    };
  }

  /**
   * Marks all unread notifications of caller as read.
   */
  async markAllAsRead(userId: string, orgId: string): Promise<MarkAllReadResponseDto> {
    const result = await this.prisma.notification.updateMany({
      where: {
        userId,
        orgId,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });

    return {
      message: 'All notifications marked as read',
      count: result.count,
    };
  }

  /**
   * Creates notifications for a leave decision within a database transaction using createMany.
   * Generates:
   * 1. Staff notification (detailed with HR comments on rejection), unless staff was the actor.
   * 2. Manager notification (sanitized: NO decision comment, NO leave type name, NO staff reason, NO balance), unless manager was the actor.
   */
  async createDecisionNotifications(
    tx: Prisma.TransactionClient,
    input: DecisionNotificationInput,
  ): Promise<void> {
    const { orgId, requestId, requestStatus, actorId, requester, segments } = input;
    const notificationsToInsert: Prisma.NotificationCreateManyInput[] = [];

    // 1. Staff Notification (Staff gets summary with segment-level decision comments)
    if (!actorId || actorId !== requester.id) {
      let staffStatusLabel = 'Decided';
      if (requestStatus === RequestStatus.approved) staffStatusLabel = 'Approved';
      else if (requestStatus === RequestStatus.rejected) staffStatusLabel = 'Rejected';
      else if (requestStatus === RequestStatus.partially_approved) staffStatusLabel = 'Partially Approved';

      const staffTitle = `Leave Request Decision: ${staffStatusLabel}`;

      const staffLines: string[] = [
        `Your leave request has been ${staffStatusLabel.toLowerCase()}. Details by segment:`,
      ];

      for (const seg of segments) {
        const kind = seg.isWfh ? 'WFH' : 'Leave';
        const startStr = typeof seg.startDate === 'string' ? seg.startDate : DateUtil.format(seg.startDate);
        const endStr = typeof seg.endDate === 'string' ? seg.endDate : DateUtil.format(seg.endDate);
        const portionStr = seg.portion === Portion.full ? 'Full Day' : seg.portion === Portion.first_half ? 'First Half' : 'Second Half';
        const decisionStr = seg.status === SegmentStatus.approved ? 'Approved' : 'Rejected';

        let line = `- ${kind} (${startStr} to ${endStr}, ${portionStr}): ${decisionStr}`;
        if (seg.status === SegmentStatus.rejected && seg.comment) {
          line += `. Reason: ${seg.comment}`;
        }
        staffLines.push(line);
      }

      notificationsToInsert.push({
        orgId,
        userId: requester.id,
        type: NotificationType.leave_decided,
        title: staffTitle,
        body: staffLines.join('\n'),
        requestId,
      });
    }

    // 2. Manager Notification (if managerId is present and manager is not the actor)
    // CRITICAL PRIVACY: Manager NEVER receives decisionComment, reason, leave type name, or balance.
    if (
      requester.managerId &&
      requester.managerId !== requester.id &&
      (!actorId || actorId !== requester.managerId)
    ) {
      const managerTitle = `Team Member Leave Decision: ${requester.name}`;
      const managerLines: string[] = [
        `Leave decision for ${requester.name}:`,
      ];

      for (const seg of segments) {
        const kind = seg.isWfh ? 'WFH' : 'Leave';
        const startStr = typeof seg.startDate === 'string' ? seg.startDate : DateUtil.format(seg.startDate);
        const endStr = typeof seg.endDate === 'string' ? seg.endDate : DateUtil.format(seg.endDate);
        const portionStr = seg.portion === Portion.full ? 'Full Day' : seg.portion === Portion.first_half ? 'First Half' : 'Second Half';
        const decisionStr = seg.status === SegmentStatus.approved ? 'Approved' : 'Rejected';

        // Sanitized segment line: ONLY who, dates, kind, portion, and decision status. NO comments.
        managerLines.push(`- ${kind} (${startStr} to ${endStr}, ${portionStr}): ${decisionStr}`);
      }

      notificationsToInsert.push({
        orgId,
        userId: requester.managerId,
        type: NotificationType.leave_decided,
        title: managerTitle,
        body: managerLines.join('\n'),
        requestId,
      });
    }

    if (notificationsToInsert.length > 0) {
      await tx.notification.createMany({
        data: notificationsToInsert,
      });
    }
  }

  /**
   * Creates notifications for active HR Admins when an org_owner's leave is auto-approved.
   * Strictly sanitized: ONLY owner name, dates, and full/half portion.
   * NEVER includes reason, leave type name, balance, or comment.
   * Never sent to the owner (actor), managers, or staff.
   */
  async createOwnerAutoApprovedNotifications(
    tx: Prisma.TransactionClient,
    input: OwnerAutoApprovedNotificationInput,
  ): Promise<void> {
    const { orgId, requestId, owner, segments } = input;
    if (segments.length === 0) return;

    const hrAdmins = await tx.user.findMany({
      where: {
        orgId,
        role: Role.hr_admin,
        active: true,
        id: { not: owner.id },
      },
      select: { id: true },
    });

    if (hrAdmins.length === 0) return;

    const { title, body } = buildSanitizedOwnerLeaveSummary(
      owner.name,
      'will be on leave',
      segments,
    );

    await tx.notification.createMany({
      data: hrAdmins.map((hr) => ({
        orgId,
        userId: hr.id,
        type: NotificationType.leave_decided,
        title,
        body,
        requestId,
      })),
    });
  }

  /**
   * Creates notifications when a leave request is cancelled (by staff, owner, or HR cancel-approved) using createMany.
   * If user cancels their own request, no notification is sent to themself.
   * When an org_owner cancels, active HR Admins are notified (sanitized: name, dates, portion only).
   */
  async createCancellationNotifications(
    tx: Prisma.TransactionClient,
    input: CancellationNotificationInput,
  ): Promise<void> {
    const { orgId, requestId, cancelledBy, actorId, requester, segments } = input;
    const notificationsToInsert: Prisma.NotificationCreateManyInput[] = [];

    // Owner cancellation: notify active HR Admins only (never owner, manager, or staff)
    if (cancelledBy === 'owner' || requester.role === Role.org_owner) {
      const hrAdmins = await tx.user.findMany({
        where: {
          orgId,
          role: Role.hr_admin,
          active: true,
          ...(actorId ? { id: { not: actorId } } : {}),
        },
        select: { id: true },
      });

      if (hrAdmins.length > 0 && segments.length > 0) {
        const { title, body } = buildSanitizedOwnerLeaveSummary(
          requester.name,
          'cancelled leave',
          segments,
        );

        for (const hr of hrAdmins) {
          notificationsToInsert.push({
            orgId,
            userId: hr.id,
            type: NotificationType.leave_cancelled,
            title,
            body,
            requestId,
          });
        }
      }

      if (notificationsToInsert.length > 0) {
        await tx.notification.createMany({ data: notificationsToInsert });
      }
      return;
    }

    // 1. Staff Notification:
    // Only sent if staff is NOT the actor who cancelled the request (e.g. HR cancelled an approved request)
    const isSelfAction = cancelledBy === 'staff' || (actorId && actorId === requester.id);
    if (!isSelfAction) {
      const staffTitle = cancelledBy === 'hr'
        ? 'Approved Leave Request Cancelled by HR'
        : 'Leave Request Cancelled';

      const staffLines: string[] = [
        cancelledBy === 'hr'
          ? 'Your approved leave request has been cancelled by HR. Any deducted leave balance has been refunded.'
          : 'Your leave request has been cancelled.',
      ];

      for (const seg of segments) {
        const kind = seg.isWfh ? 'WFH' : 'Leave';
        const startStr = typeof seg.startDate === 'string' ? seg.startDate : DateUtil.format(seg.startDate);
        const endStr = typeof seg.endDate === 'string' ? seg.endDate : DateUtil.format(seg.endDate);
        const portionStr = seg.portion === Portion.full ? 'Full Day' : seg.portion === Portion.first_half ? 'First Half' : 'Second Half';
        staffLines.push(`- ${kind} (${startStr} to ${endStr}, ${portionStr})`);
      }

      notificationsToInsert.push({
        orgId,
        userId: requester.id,
        type: NotificationType.leave_cancelled,
        title: staffTitle,
        body: staffLines.join('\n'),
        requestId,
      });
    }

    // 2. Manager Notification (if managerId is present and manager is not the actor)
    if (
      requester.managerId &&
      requester.managerId !== requester.id &&
      (!actorId || actorId !== requester.managerId)
    ) {
      const managerTitle = `Team Member Leave Cancelled: ${requester.name}`;
      const managerLines: string[] = [
        `Leave for ${requester.name} has been cancelled:`,
      ];

      for (const seg of segments) {
        const kind = seg.isWfh ? 'WFH' : 'Leave';
        const startStr = typeof seg.startDate === 'string' ? seg.startDate : DateUtil.format(seg.startDate);
        const endStr = typeof seg.endDate === 'string' ? seg.endDate : DateUtil.format(seg.endDate);
        const portionStr = seg.portion === Portion.full ? 'Full Day' : seg.portion === Portion.first_half ? 'First Half' : 'Second Half';
        managerLines.push(`- ${kind} (${startStr} to ${endStr}, ${portionStr})`);
      }

      notificationsToInsert.push({
        orgId,
        userId: requester.managerId,
        type: NotificationType.leave_cancelled,
        title: managerTitle,
        body: managerLines.join('\n'),
        requestId,
      });
    }

    if (notificationsToInsert.length > 0) {
      await tx.notification.createMany({
        data: notificationsToInsert,
      });
    }
  }
}
