'use client';

import Image from 'next/image';
import { ShieldCheckIcon } from '@heroicons/react/24/solid';
import generateQRCode, { QROptions } from '@/server/generateQRCode';
import { useEffect, useMemo, useState } from 'react';
import CheckinButton from '@/app/(auth)/admin/qr/checkin_components/CheckInButton';
import { GetUsersOutput, trpc } from '@/trpc/client';
import { EventType } from '@/db/schema/events';
import { useToast } from '@/hooks/use-toast';
import {
    formatTicketRegionShortLabel,
    isEligibleForHackathonTicketQr,
} from '@/lib/applicationAcceptStatus';
import { getApplicationEventLocationKey } from '@/lib/applicationEventLocation';
import { hackathonAtom } from '@/app/(auth)/ClientContext';
import { useAtomValue } from 'jotai';
import type { InputFormPageData } from '@/components/application_components/types';
import {
    Drawer,
    DrawerContent,
    DrawerHeader,
    DrawerTitle,
    DrawerDescription,
} from '@/components/ui/drawer';

type CheckInTicketProps = {
    currentHacker: GetUsersOutput[0];
    eventType: EventType;
    eventId: number;
    challengeId?: number;
    hackathonId: number;
    onClose: () => void;
    open: boolean;
    variablePoints?: boolean;
    minPoints?: number;
    maxPoints?: number;
    pointsPerCompletion?: number;
    maxCompletions?: number;
};

export default function CheckinTicket({
    currentHacker,
    eventType,
    eventId,
    challengeId,
    hackathonId,
    onClose,
    open,
    variablePoints = false,
    minPoints = 1,
    maxPoints = 1,
    pointsPerCompletion = 1,
    maxCompletions = 1,
}: CheckInTicketProps) {
    const [QRCode, setQRCode] = useState('/qrfinder.svg');
    const pfp = '/favicon.png';
    const { toast } = useToast();

    const isChallenge = challengeId != null && challengeId > 0;

    const submitCheckIn = trpc.checkIn.checkIn.useMutation();
    const submitChallenge = trpc.challenges.completeChallenge.useMutation();
    const isCheckedIn = trpc.checkIn.isCheckedIn;
    const isChallengeComplete = trpc.challenges.isChallengeComplete;

    const [checkInStatus, setCheckInStatus] = useState(false);
    const [checkInTime, setCheckInTime] = useState('N/A');
    const [waiverConfirmOpen, setWaiverConfirmOpen] = useState(false);
    const isMultiCompletion = !variablePoints && maxCompletions > 1;
    const needsPointsInput = variablePoints || isMultiCompletion;
    const [pointsAwarded, setPointsAwarded] = useState(
        variablePoints ? maxPoints : pointsPerCompletion * maxCompletions
    );
    const [completions, setCompletions] = useState(maxCompletions);

    const handleOpenChange = (open: boolean) => {
        if (!open) {
            onClose();
        }
    };

    const checked = isCheckedIn.useQuery(
        {
            userId: currentHacker?.id,
            eventId: eventId,
        },
        {
            enabled:
                open &&
                !isChallenge &&
                Boolean(currentHacker?.id) &&
                eventId > 0,
        }
    );

    const challengeStatus = isChallengeComplete.useQuery(
        {
            userId: currentHacker?.id,
            challengeId: challengeId ?? 0,
        },
        {
            enabled:
                open &&
                isChallenge &&
                Boolean(currentHacker?.id) &&
                (challengeId ?? 0) > 0,
        }
    );

    const waiverQuery = trpc.checkIn.getWaiverState.useQuery(
        {
            hackathonId,
            userId: currentHacker?.id ?? 0,
        },
        {
            enabled:
                open &&
                !isChallenge &&
                hackathonId > 0 &&
                Boolean(currentHacker?.id),
        }
    );

    const under19 = waiverQuery.data?.under19 === true;
    const waiverStatus = waiverQuery.data?.waiverStatus ?? 'not_required';
    const waiverRequired = under19 && waiverStatus !== 'verified';

    const hackathon = useAtomValue(hackathonAtom);
    const applicationQuestionPages = (hackathon?.applicationQuestionPages ??
        []) as InputFormPageData[];

    const applicationQuery =
        trpc.applications.getApplicationByHackathonAndUserId.useQuery(
            { hackathonId, userId: currentHacker.id },
            {
                enabled: open && Boolean(currentHacker.id) && hackathonId > 0,
            }
        );

    const acceptanceCheckPending =
        open &&
        hackathonId > 0 &&
        Boolean(currentHacker.id) &&
        applicationQuery.isPending;

    const acceptedForCheckIn = isEligibleForHackathonTicketQr(
        applicationQuery.data?.currentStatus
    );

    const showLocationOnTicket = hackathon.isMultipleLocations === true;

    const scannerAttendanceLabel = useMemo(() => {
        if (!showLocationOnTicket) {
            return '';
        }
        return formatTicketRegionShortLabel(
            getApplicationEventLocationKey(
                applicationQuery.data?.response as Record<
                    string,
                    unknown
                > | null,
                applicationQuestionPages
            )
        );
    }, [
        showLocationOnTicket,
        applicationQuery.data?.response,
        applicationQuestionPages,
    ]);

    const hackerRoleLine = useMemo(() => {
        if (acceptanceCheckPending) {
            return 'Hacker';
        }
        if (!acceptedForCheckIn) {
            return 'Hacker · NOT ACCEPTED';
        }
        if (scannerAttendanceLabel) {
            return `Hacker · ${scannerAttendanceLabel}`;
        }
        return 'Hacker';
    }, [acceptanceCheckPending, acceptedForCheckIn, scannerAttendanceLabel]);

    useEffect(() => {
        setCompletions(maxCompletions);
        setPointsAwarded(
            variablePoints ? maxPoints : pointsPerCompletion * maxCompletions
        );
    }, [
        minPoints,
        maxPoints,
        eventId,
        variablePoints,
        pointsPerCompletion,
        maxCompletions,
    ]);

    useEffect(() => {
        if (isChallenge) {
            if (challengeStatus.data) {
                setCheckInStatus(challengeStatus.data.isComplete);
                if (
                    challengeStatus.data.isComplete &&
                    challengeStatus.data.completedAt
                ) {
                    setCheckInTime(
                        new Date(
                            challengeStatus.data.completedAt
                        ).toLocaleString()
                    );
                }
            }
            return;
        }
        if (checked.data) {
            setCheckInStatus(checked.data.isCheckedIn);
            if (checked.data.isCheckedIn && checked.data.checkInTime) {
                setCheckInTime(
                    new Date(checked.data.checkInTime).toLocaleString()
                );
            }
        }
    }, [checked.data, challengeStatus.data, isChallenge]);

    const toggleCheckInStatus = async () => {
        if (!currentHacker?.id) return;
        if (acceptanceCheckPending) return;
        if (!acceptedForCheckIn) return;

        let awarded: number | undefined;
        let timesToAward = 1;
        if (variablePoints) {
            if (
                !Number.isInteger(pointsAwarded) ||
                pointsAwarded < minPoints ||
                pointsAwarded > maxPoints
            ) {
                toast({
                    title: `Points must be between ${minPoints} and ${maxPoints}`,
                    variant: 'error',
                });
                return;
            }
            awarded = pointsAwarded;
        } else if (isMultiCompletion) {
            if (
                !Number.isInteger(completions) ||
                completions < 1 ||
                completions > maxCompletions
            ) {
                toast({
                    title: `Times must be between 1 and ${maxCompletions}`,
                    variant: 'error',
                });
                return;
            }
            timesToAward = completions;
        }

        if (isChallenge) {
            for (let i = 0; i < timesToAward; i++) {
                await submitChallenge.mutateAsync({
                    userId: currentHacker.id,
                    challengeId: challengeId!,
                    ...(awarded != null ? { pointsAwarded: awarded } : {}),
                });
            }
            challengeStatus.refetch();
        } else {
            if (waiverRequired) {
                setWaiverConfirmOpen(true);
                return;
            }

            try {
                await submitCheckIn.mutateAsync({
                    userId: currentHacker.id,
                    eventId: eventId,
                    ...(awarded != null
                        ? { pointsAwarded: awarded }
                        : isMultiCompletion
                          ? {
                                pointsAwarded:
                                    timesToAward * pointsPerCompletion,
                            }
                          : {}),
                });
                await checked.refetch();
                await waiverQuery.refetch();
                setWaiverConfirmOpen(false);
            } catch (error) {
                const message = error instanceof Error ? error.message : '';
                if (message.includes('WAIVER_REQUIRED')) {
                    await waiverQuery.refetch();
                    setWaiverConfirmOpen(true);
                    return;
                }
                toast({
                    title: message || 'Check-in failed',
                    variant: 'error',
                });
                return;
            }
        }

        toast({
            title: isChallenge
                ? 'Challenge completed!'
                : 'Successfully checked in!',
            variant: 'success',
        });
    };

    const confirmWaiverAndCheckIn = async () => {
        if (!currentHacker?.id) return;

        const pointsAwardedForWaiver = variablePoints
            ? pointsAwarded
            : isMultiCompletion
              ? completions * pointsPerCompletion
              : undefined;

        try {
            await submitCheckIn.mutateAsync({
                userId: currentHacker.id,
                eventId,
                ...(pointsAwardedForWaiver != null
                    ? { pointsAwarded: pointsAwardedForWaiver }
                    : {}),
                waiverAcknowledged: true,
            });
            await checked.refetch();
            await waiverQuery.refetch();
            setWaiverConfirmOpen(false);
            toast({
                title: 'Waiver verified — checked in!',
                variant: 'success',
            });
        } catch (error) {
            setWaiverConfirmOpen(false);
            toast({
                title:
                    error instanceof Error ? error.message : 'Check-in failed',
                variant: 'error',
            });
        }
    };

    useEffect(() => {
        const fetchQRcode = async () => {
            if (!currentHacker?.id) {
                return;
            }

            const opts: QROptions = {
                margin: 1,
                scale: 10,
                color: {
                    dark: '#FFFFFF',
                    light: '#0000',
                },
            };
            const code = await generateQRCode(
                currentHacker.id.toString(),
                opts
            );

            setQRCode(code);
        };

        fetchQRcode();
    }, [currentHacker?.id]);

    return (
        <Drawer open={open} onOpenChange={handleOpenChange}>
            <DrawerContent
                className="max-h-[min(90vh,calc(100dvh-6rem))]"
                overlayZIndex={50}
            >
                {currentHacker?.id && (
                    <div className="relative flex w-full flex-col items-center justify-start gap-2 pb-6">
                        <DrawerHeader className="pb-4">
                            <div className="flex flex-col items-center justify-center">
                                <Image
                                    src={pfp}
                                    alt="Profile Picture"
                                    width={44}
                                    height={44}
                                    className="mb-4 block rounded-full"
                                />
                                <DrawerTitle className="mb-1">
                                    {currentHacker.firstName +
                                        ' ' +
                                        currentHacker.lastName}
                                </DrawerTitle>
                                <DrawerDescription className="text-center">
                                    {hackerRoleLine}
                                </DrawerDescription>
                            </div>
                        </DrawerHeader>

                        <div className="relative aspect-square h-48 w-48">
                            <Image
                                src={QRCode}
                                alt="QR Code"
                                fill
                                className="object-contain"
                            />
                        </div>

                        <div className="mt-4 flex w-full flex-col items-start justify-start overflow-hidden rounded-lg bg-neutral-900 py-4">
                            <div className="flex w-full flex-col items-start justify-start gap-3">
                                <div className="flex w-full items-center justify-between">
                                    <div className="text-sm text-white/60">
                                        Status
                                    </div>
                                    <div className="flex items-center justify-end">
                                        <div
                                            className={`flex items-center justify-center gap-1 rounded-lg px-3 py-1 ${
                                                checkInStatus
                                                    ? 'bg-success-950 text-success-300'
                                                    : 'bg-brand-950 text-white/60'
                                            }`}
                                        >
                                            <div className="text-center text-sm font-medium">
                                                {checkInStatus
                                                    ? 'Checked In'
                                                    : 'Not Checked In'}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px w-full border-t border-neutral-700/20" />

                                <div className="flex w-full items-center justify-between">
                                    <div className="text-sm leading-tight font-normal text-white/60">
                                        Check-in time
                                    </div>
                                    <div className="flex items-center justify-end">
                                        <div className="flex items-center justify-center rounded-lg bg-neutral-800 px-3 py-1">
                                            <div className="text-center text-sm font-medium text-white/60">
                                                {checkInTime}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {under19 && (
                                    <>
                                        <div className="h-px w-full border-t border-neutral-700/20" />
                                        <div className="flex w-full items-center justify-between gap-3">
                                            <div className="flex items-center gap-1.5 text-sm text-white/60">
                                                <ShieldCheckIcon className="size-4" />
                                                Under 19
                                            </div>
                                            <div
                                                className={`flex items-center justify-center rounded-lg px-3 py-1 text-sm font-medium ${
                                                    waiverStatus === 'verified'
                                                        ? 'bg-success-950 text-success-300'
                                                        : 'bg-caution-500/15 text-caution-500'
                                                }`}
                                            >
                                                Waiver{' '}
                                                {waiverStatus === 'verified'
                                                    ? 'verified'
                                                    : 'required'}
                                            </div>
                                        </div>
                                    </>
                                )}

                                {needsPointsInput && !checkInStatus && (
                                    <>
                                        <div className="h-px w-full border-t border-neutral-700/20" />
                                        {variablePoints ? (
                                            <div className="flex w-full items-center justify-between gap-3">
                                                <div className="text-sm leading-tight font-normal text-white/60">
                                                    Points ({minPoints}–
                                                    {maxPoints})
                                                </div>
                                                <input
                                                    type="number"
                                                    min={minPoints}
                                                    max={maxPoints}
                                                    value={pointsAwarded}
                                                    onChange={(e) => {
                                                        const n = Number(
                                                            e.target.value
                                                        );
                                                        setPointsAwarded(
                                                            Number.isFinite(n)
                                                                ? n
                                                                : minPoints
                                                        );
                                                    }}
                                                    className="w-20 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1 text-center text-sm font-medium text-white"
                                                />
                                            </div>
                                        ) : (
                                            <div className="flex w-full flex-col gap-2">
                                                <div className="flex w-full items-center justify-between gap-3">
                                                    <div className="text-sm leading-tight font-normal text-white/60">
                                                        Times (1–
                                                        {maxCompletions})
                                                    </div>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={maxCompletions}
                                                        value={completions}
                                                        onChange={(e) => {
                                                            const n = Number(
                                                                e.target.value
                                                            );
                                                            setCompletions(
                                                                Number.isFinite(
                                                                    n
                                                                )
                                                                    ? n
                                                                    : 1
                                                            );
                                                        }}
                                                        className="w-20 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1 text-center text-sm font-medium text-white"
                                                    />
                                                </div>
                                                <div className="text-right text-xs text-white/50">
                                                    {pointsPerCompletion} ×{' '}
                                                    {completions} ={' '}
                                                    {pointsPerCompletion *
                                                        completions}{' '}
                                                    pts
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            <div className="mt-6 w-full">
                                {waiverConfirmOpen && !isChallenge ? (
                                    <div className="border-caution-500/40 bg-caution-500/10 w-full rounded-lg border p-3">
                                        <p className="text-sm font-medium text-white">
                                            Has the signed SFSS waiver been
                                            presented in person?
                                        </p>
                                        <p className="mt-1 text-xs text-white/60">
                                            Confirming marks the waiver verified
                                            and completes check-in.
                                        </p>
                                        <div className="mt-3 flex gap-2">
                                            <button
                                                type="button"
                                                className="flex-1 rounded-lg border border-neutral-600/60 px-3 py-2 text-sm font-medium text-white"
                                                onClick={() =>
                                                    setWaiverConfirmOpen(false)
                                                }
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="button"
                                                className="bg-caution-500 flex-1 rounded-lg px-3 py-2 text-sm font-semibold text-neutral-900"
                                                onClick={
                                                    confirmWaiverAndCheckIn
                                                }
                                            >
                                                Waiver presented
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <CheckinButton
                                        eventType={eventType}
                                        isChallenge={isChallenge}
                                        checkInStatus={checkInStatus}
                                        toggleCheckInStatus={
                                            toggleCheckInStatus
                                        }
                                        acceptanceCheckPending={
                                            acceptanceCheckPending
                                        }
                                        acceptedForCheckIn={acceptedForCheckIn}
                                        userName={
                                            currentHacker.firstName +
                                            ' ' +
                                            currentHacker.lastName
                                        }
                                    />
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    );
}
