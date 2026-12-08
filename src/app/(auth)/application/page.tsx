import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import dayjs from 'dayjs';

import Image from 'next/image';
import { connection } from 'next/server';
import ApplicationPageComponent from '@/app/(auth)/application/ApplicationPage';
import { formatPacificDate } from '@/lib/datetime/pacific';
import { getCachedActiveHackathon } from '@/server/getCachedActiveHackathon';

type ApplicationPageProps = {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default function ApplicationPage({
    searchParams,
}: ApplicationPageProps) {
    return (
        <Suspense fallback={null}>
            <ApplicationPageContent searchParams={searchParams} />
        </Suspense>
    );
}

async function ApplicationPageContent({ searchParams }: ApplicationPageProps) {
    await connection();
    const params = await searchParams;

    const hackathon = await getCachedActiveHackathon();
    const applicationOpen = hackathon?.applicationOpen ?? null;
    const applicationCloses = hackathon?.applicationCloses ?? null;

    const bypass =
        process.env.APPLY_BYPASS &&
        params['appbypass'] === process.env.APPLY_BYPASS;

    const beforeOpen =
        applicationOpen != null && dayjs().isBefore(dayjs(applicationOpen));

    const pastDeadline =
        applicationCloses != null && dayjs().isAfter(dayjs(applicationCloses));

    if (beforeOpen && !bypass) {
        return (
            <div className="flex h-full w-full flex-col items-center justify-center gap-8">
                <Image
                    src="/login/sad-otter.webp"
                    width={699}
                    height={725}
                    className="max-w-[240px]"
                    alt="An otter has dropped their mint chocolate ice cream. They look distraught."
                ></Image>
                <div className="text-center text-white">
                    <p className="text-brand-400 mb-2 text-sm font-semibold">
                        Applications Not Open Yet
                    </p>
                    <h1 className="mb-3 text-3xl leading-tight font-semibold text-balance text-white">
                        Applications for this event open on{' '}
                        {formatPacificDate(applicationOpen, true)}.
                    </h1>
                </div>
                <Button
                    size="cozy"
                    variant="brand"
                    hierarchy="primary"
                    className="bg-brand-600 hover:bg-brand-700 text-white"
                >
                    <a href="/home">Return to home</a>
                </Button>
            </div>
        );
    }

    if (pastDeadline && !bypass) {
        return (
            <div className="flex h-full w-full flex-col items-center justify-center gap-8">
                <Image
                    src="/login/sad-otter.webp"
                    width={699}
                    height={725}
                    className="max-w-[240px]"
                    alt="An otter has dropped their mint chocolate ice cream. They look distraught."
                ></Image>
                <div className="text-center text-white">
                    <p className="text-brand-400 mb-2 text-sm font-semibold">
                        Application Closed!
                    </p>
                    <h1 className="mb-3 text-3xl leading-tight font-semibold text-balance text-white">
                        Unfortunately application for this event is closed, see
                        you next time!
                    </h1>
                </div>
                <Button
                    size="cozy"
                    variant="brand"
                    hierarchy="primary"
                    className="bg-brand-600 hover:bg-brand-700 text-white"
                >
                    <a href="/home">Return to home</a>
                </Button>
            </div>
        );
    }

    return <ApplicationPageComponent />;
}
