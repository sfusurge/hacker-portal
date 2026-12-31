import { z } from 'zod';

export const devpostMemberSeatSchema = z.object({
    seat: z.number().int().positive(),
    firstName: z.string().trim().min(1).max(128).nullable(),
    lastName: z.string().trim().min(1).max(128).nullable(),
    email: z.string().trim().max(255).nullable(),
});

export const devpostImportProjectSchema = z.object({
    sourceRow: z.number().int().positive(),
    title: z.string().trim().min(1).max(512),
    submissionUrl: z.string().trim().url().max(2048),
    teamName: z.string().trim().min(1).max(256).nullable(),
    memberSeats: z.array(devpostMemberSeatSchema).min(1).max(25),
    tracks: z.array(z.string().trim().min(1).max(512)).default([]),
    kind: z.enum(['software', 'hardware']),
});

export const devpostCsvParseInputSchema = z.object({
    contents: z
        .string()
        .min(1)
        .max(10 * 1024 * 1024),
});

export const devpostSeatMatchResultSchema = z.discriminatedUnion('status', [
    z.object({
        status: z.literal('matched'),
        seat: devpostMemberSeatSchema,
        userId: z.number().int().positive(),
        method: z.enum(['email', 'unique_name']),
    }),
    z.object({
        status: z.literal('exception'),
        seat: devpostMemberSeatSchema,
        code: z.enum([
            'no_match',
            'ambiguous_email',
            'ambiguous_name',
            'duplicate_member_seat',
        ]),
        candidateUserIds: z.array(z.number().int().positive()).default([]),
    }),
]);

export const devpostImportInputSchema = z.object({
    hackathonId: z.number().int().positive(),
    checkInEventId: z.number().int().positive(),
    projects: z.array(devpostImportProjectSchema).min(1).max(5_000),
});

export const devpostProjectImportResultSchema = z.object({
    sourceRow: z.number().int().positive(),
    title: z.string().min(1),
    submissionUrl: z.string().url(),
    status: z.enum(['imported', 'needs_review']),
    action: z.enum(['created', 'updated', 'unchanged', 'failed']),
    teamId: z.number().int().positive().nullable(),
    teamName: z.string().min(1).nullable(),
    teamResolution: z.enum([
        'existing_team',
        'created_team',
        'unlinked',
        'conflict',
    ]),
    tracks: z.array(z.string()),
    kind: z.enum(['software', 'hardware']),
    seatResults: z.array(devpostSeatMatchResultSchema),
    issues: z.array(
        z.object({
            code: z.string().min(1),
            message: z.string().min(1),
        })
    ),
});

export const devpostImportResultSchema = z.object({
    projects: z.array(devpostProjectImportResultSchema),
    summary: z.object({
        created: z.number().int().nonnegative(),
        updated: z.number().int().nonnegative(),
        unchanged: z.number().int().nonnegative(),
        needsReview: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
    }),
});

export type DevpostMemberSeat = z.infer<typeof devpostMemberSeatSchema>;
export type DevpostImportProject = z.infer<typeof devpostImportProjectSchema>;
export type DevpostSeatMatchResult = z.infer<
    typeof devpostSeatMatchResultSchema
>;
export type DevpostImportInput = z.infer<typeof devpostImportInputSchema>;
export type DevpostImportResult = z.infer<typeof devpostImportResultSchema>;
export type DevpostProjectImportResult = z.infer<
    typeof devpostProjectImportResultSchema
>;
