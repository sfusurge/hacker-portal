'use client';

import { useCallback } from 'react';
import type { Row } from '@tanstack/react-table';
import { trpc } from '@/trpc/client';
import type { StatusEnum, WaiverStatusEnum } from '@/db/schema/applications';
import { getEffectiveWaiverStatus } from '@/lib/applications/under19';
import { getAcceptPendingStatusForEventLocation } from '@/lib/applicationAcceptStatus';
import { isAcceptedStatus } from './statusCells';
import type { Applicant } from './types';

export function useReviewApplicantMutations(hackathonId: number) {
    const utils = trpc.useUtils();

    const batchUpdateApplicationStatus =
        trpc.applications.updateApplicationBatch.useMutation({
            onSuccess: async (updatedEntries) => {
                await utils.applications.getApplications.cancel();

                const userIdToUpdatedEntries = new Map(
                    updatedEntries.map((entry) => [entry.userId, entry])
                );

                utils.applications.getApplications.setInfiniteData(
                    {
                        hackathonId,
                    },
                    (old) => {
                        if (!old) {
                            return {
                                pageParams: [],
                                pages: [],
                            };
                        }

                        return {
                            ...old,
                            pages: old.pages.map((page) => {
                                return {
                                    ...page,
                                    applications: page.applications.map(
                                        (application) => {
                                            if (
                                                !userIdToUpdatedEntries.has(
                                                    application.userId
                                                )
                                            ) {
                                                return application;
                                            }

                                            const updatedEntry =
                                                userIdToUpdatedEntries.get(
                                                    application.userId
                                                )!;

                                            return {
                                                ...application,
                                                currentStatus:
                                                    updatedEntry.currentStatus,
                                                pendingStatus:
                                                    updatedEntry.pendingStatus,
                                                flagged: updatedEntry.flagged,
                                                hsFlagged:
                                                    updatedEntry.hsFlagged,
                                                waiverStatus:
                                                    getEffectiveWaiverStatus(
                                                        updatedEntry.hsFlagged,
                                                        updatedEntry.waiverStatus
                                                    ),
                                            };
                                        }
                                    ),
                                };
                            }),
                        };
                    }
                );
            },
        });

    const updateApplicantById = useCallback(
        async (
            userId: number,
            {
                pendingStatus,
                status,
                flagged,
                hsFlagged,
                waiverStatus,
            }: {
                status?: StatusEnum;
                pendingStatus?: StatusEnum;
                flagged?: boolean;
                hsFlagged?: boolean;
                waiverStatus?: WaiverStatusEnum;
            }
        ) => {
            await batchUpdateApplicationStatus.mutateAsync({
                hackathonId,
                userIds: [userId],
                pendingStatus,
                status,
                flagged,
                hsFlagged,
                waiverStatus,
            });
        },
        [batchUpdateApplicationStatus, hackathonId]
    );

    const batchUpdateApplicants = useCallback(
        async (
            rows: Row<Applicant>[],
            {
                pendingStatus,
                status,
                flagged,
                hsFlagged,
                waiverStatus,
            }: {
                status?: StatusEnum;
                pendingStatus?: StatusEnum;
                flagged?: boolean;
                hsFlagged?: boolean;
                waiverStatus?: WaiverStatusEnum;
            }
        ) => {
            const ids = rows.map((row) => row.original.id);

            if (ids.length === 0) {
                return;
            }

            await batchUpdateApplicationStatus.mutateAsync({
                hackathonId,
                userIds: ids,
                pendingStatus,
                status,
                flagged,
                hsFlagged,
                waiverStatus,
            });
        },
        [batchUpdateApplicationStatus, hackathonId]
    );

    const batchSetPendingStatus = useCallback(
        async (rows: Row<Applicant>[], next: StatusEnum) => {
            if (!isAcceptedStatus(next)) {
                await batchUpdateApplicants(rows, { pendingStatus: next });
                return;
            }

            // Accept → location-aware pending (RSVP / payment / virtual Accepted).
            const groups = new Map<StatusEnum, Row<Applicant>[]>();
            for (const row of rows) {
                const pending = getAcceptPendingStatusForEventLocation(
                    row.original.eventLocationKey
                );
                const list = groups.get(pending) ?? [];
                list.push(row);
                groups.set(pending, list);
            }

            for (const [pendingStatus, groupRows] of groups) {
                await batchUpdateApplicants(groupRows, { pendingStatus });
            }
        },
        [batchUpdateApplicants]
    );

    return {
        batchUpdateApplicationStatus,
        updateApplicantById,
        batchUpdateApplicants,
        batchSetPendingStatus,
        isPending: batchUpdateApplicationStatus.isPending,
    };
}
