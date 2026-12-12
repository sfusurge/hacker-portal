import { createCaller } from '@/server/appRouter';
import { getCachedActiveHackathon } from '@/server/getCachedActiveHackathon';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ClientCalendarPage } from './ClientCalendarPage';

export default function CalendarPage() {
    return (
        <Suspense fallback={null}>
            <CalendarContent />
        </Suspense>
    );
}

async function CalendarContent() {
    // Read the session at request time. Without this the prerender can finish
    // while the session lookup is still in flight, and the database fetch
    // rejects with HANGING_PROMISE_REJECTION on /schedule.
    await connection();

    const trpcClient = createCaller({});

    const hackathon = await getCachedActiveHackathon();
    const ssrEvents = await trpcClient.events.getEvents({
        hackathonId: hackathon.id,
    });

    return <ClientCalendarPage events={ssrEvents} />;
}
