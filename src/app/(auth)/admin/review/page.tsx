'use client';

import ReviewApplicationsTable, {
    type Applicant,
    sideCardAtomSJ,
} from '@/app/(auth)/admin/review/components/ReviewApplicationsTable';
import { useCallback, useEffect, useMemo, useState } from 'react';
import SideCard from '@/app/(auth)/admin/review/components/SideCard';
import { useSetAtom, useAtomValue } from 'jotai';
import { hackathonAtom } from '@/app/(auth)/ClientContext';
import { trpc } from '@/trpc/client';
import { ApplicationWithTeamInfo } from '@/server/routers/applicationsRouter';
import { formatEventLocationLabel } from '@/lib/applicationAcceptStatus';
import { ReviewTableAblySubscriber } from '@/components/admin/review/ReviewTableAblySubscriber';
import type { InputFormPageData } from '@/components/application_components/types';
import {
    getApplicationResponseField,
    getApplicationResponseString,
} from '@/lib/applications/applicationReviewExport';
import { getEffectiveWaiverStatus } from '@/lib/applications/under19';

export type { Applicant };

export default function ReviewApplicationsPage() {
    const hackathon = useAtomValue(hackathonAtom);

    const [isSideCardOpen, setIsSideCardOpen] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [navigationList, setNavigationList] = useState<Applicant[] | null>(
        null
    );
    const [refreshFlag, setRefreshFlag] = useState(0);
    const setSideCardAtom = useSetAtom(sideCardAtomSJ);
    const currentApp = useAtomValue(sideCardAtomSJ);

    const applicationData = trpc.applications.getApplications.useInfiniteQuery(
        { hackathonId: hackathon?.id! },
        { getNextPageParam: (last) => last.nextToken }
    );
    const { data: applicationCountData } =
        trpc.applications.getApplicationCount.useQuery(
            { hackathonId: hackathon?.id! },
            { enabled: !!hackathon?.id }
        );

    const applications = useMemo(
        () => applicationData.data?.pages.flatMap((p) => p.applications) ?? [],
        [applicationData.data]
    );
    const applicationDataMap = useMemo(() => {
        const map = new Map<number, ApplicationWithTeamInfo>();

        for (const appData of applications) {
            map.set(appData.userId, appData as ApplicationWithTeamInfo);
        }

        return map;
    }, [applications]);

    const applicationQuestionPages = (hackathon?.applicationQuestionPages ??
        []) as InputFormPageData[];

    const data = useMemo(
        () => transformResponse(applications, applicationQuestionPages),
        [applications, applicationQuestionPages]
    );

    const navList = navigationList ?? data;

    const refresh = () => setRefreshFlag((f) => f + 1);

    // Keep pulling server batches until everything is in cache (don't wait for next page).
    useEffect(() => {
        if (
            !applicationData.hasNextPage ||
            applicationData.isFetchingNextPage ||
            applicationData.isLoading
        ) {
            return;
        }
        void applicationData.fetchNextPage();
    }, [
        applicationData.hasNextPage,
        applicationData.isFetchingNextPage,
        applicationData.isLoading,
        applicationData.fetchNextPage,
        applicationData.data?.pages.length,
    ]);

    const handleNavigationListChange = useCallback(
        (applicants: Applicant[]) => {
            setNavigationList((prev) => {
                if (
                    prev &&
                    prev.length === applicants.length &&
                    prev.every((row, i) => row.id === applicants[i]?.id)
                ) {
                    return prev;
                }
                return applicants;
            });
        },
        []
    );

    const openSideCard = () => setIsSideCardOpen(true);
    const closeSideCard = () => setIsSideCardOpen(false);

    const onNext = () => {
        const currentId = currentApp?.userId;
        let i = selectedIndex ?? -1;
        if (currentId != null) {
            const byId = navList.findIndex((d) => d.id === currentId);
            if (byId !== -1) i = byId;
        }
        const next = Math.min(i + 1, navList.length - 1);
        jumpToIndex(next);
    };

    const onPrev = () => {
        const currentId = currentApp?.userId;
        let i = selectedIndex ?? 0;
        if (currentId != null) {
            const idx = navList.findIndex((d) => d.id === currentId);
            if (idx !== -1) i = idx;
        }
        const next = Math.max(i - 1, 0);
        jumpToIndex(next);
    };

    function jumpToIndex(nextIdx: number) {
        if (nextIdx < 0 || nextIdx >= navList.length) return;
        setSelectedIndex(nextIdx);
        const sel = navList[nextIdx];
        const full = applicationDataMap.get(sel.id);
        if (full) setSideCardAtom(full);
    }

    useEffect(() => {
        if (!isSideCardOpen) return;

        if (navList.length === 0) {
            setIsSideCardOpen(false);
            setSelectedIndex(null);
            return;
        }

        const currentId = currentApp?.userId;
        let idx =
            currentId != null
                ? navList.findIndex((d) => d.id === currentId)
                : -1;
        if (idx === -1) idx = 0;

        const target = navList[idx];
        setSelectedIndex((prev) => (prev === idx ? prev : idx));

        if (target && target.id !== currentId) {
            const full = applicationDataMap.get(target.id);
            if (full) setSideCardAtom(full);
        }
    }, [
        navList,
        isSideCardOpen,
        currentApp?.userId,
        applicationDataMap,
        setSideCardAtom,
    ]);

    useEffect(() => {
        applicationData.refetch();
    }, [refreshFlag]);

    return (
        <div>
            {hackathon?.id ? (
                <ReviewTableAblySubscriber hackathonId={hackathon.id} />
            ) : null}
            <ReviewApplicationsTable
                data={data}
                applicationQuestionPages={applicationQuestionPages}
                applicationCount={applicationCountData?.applicationCount ?? -1}
                applicationDataMap={applicationDataMap}
                onNavigationListChange={handleNavigationListChange}
                onRowClick={(app) => {
                    const idx = navList.findIndex((d) => d.id === app.id);
                    setSelectedIndex(idx === -1 ? null : idx);
                    const full = applicationDataMap.get(app.id);
                    if (full) setSideCardAtom(full);
                    openSideCard();
                }}
                hackathonId={hackathon!.id}
            />

            <SideCard
                key={currentApp?.userId ?? 'closed'}
                visible={isSideCardOpen}
                onclose={closeSideCard}
                onPrev={onPrev}
                onNext={onNext}
                onRefresh={refresh}
                applicantIndex={selectedIndex ?? undefined}
                applicantTotal={navList.length}
            />
        </div>
    );
}

function transformResponse(
    response: any[],
    applicationQuestionPages: InputFormPageData[]
) {
    return response
        .map((item) => {
            const r = (item.response ?? {}) as Record<string, unknown>;

            const eventLocationRaw = getApplicationResponseField(
                r,
                applicationQuestionPages,
                'location'
            );

            const members = item.members;
            const checkIns = item.checkIns;
            const lastEmailSent = item.lastEmailSent;

            const teamName = item.teamName
                ? `${item.teamName} (${item.teamId})`
                : '';

            const eventLocationKey =
                typeof eventLocationRaw === 'string' ? eventLocationRaw : '';

            return {
                id: Number(item.userId),
                teamName,
                currentStatus: item.currentStatus,
                pendingStatus: item.pendingStatus,
                flagged: Boolean(item.flagged),
                hsFlagged: Boolean(item.hsFlagged),
                waiverStatus: getEffectiveWaiverStatus(
                    Boolean(item.hsFlagged),
                    item.waiverStatus ?? 'not_required'
                ),
                lastEmailSent,
                applicationDate: new Date(item.createdDate),
                members,
                firstName: getApplicationResponseString(
                    r,
                    applicationQuestionPages,
                    'firstName'
                ),
                lastName: getApplicationResponseString(
                    r,
                    applicationQuestionPages,
                    'lastName'
                ),
                email: getApplicationResponseString(
                    r,
                    applicationQuestionPages,
                    'email'
                ),
                eventLocation: formatEventLocationLabel(eventLocationKey),
                eventLocationKey,
                checkIns,
                response: r,
            };
        })
        .sort((a, b) => {
            const teamA = a.teamName.toLowerCase();
            const teamB = b.teamName.toLowerCase();

            if (teamA && teamB) {
                return teamA.localeCompare(teamB);
            }

            if (a.teamName) {
                return -1;
            }

            if (b.teamName) {
                return 1;
            }

            return 0;
        });
}
