import { z } from 'zod';

export const devpostMemberSeatSchema = z.object({
    seat: z.number().int().positive(),
    firstName: z.string().trim().min(1).max(128).nullable(),
    lastName: z.string().trim().min(1).max(128).nullable(),
    email: z.string().trim().email().max(255).nullable(),
});

export const devpostImportProjectSchema = z.object({
    sourceRow: z.number().int().positive(),
    title: z.string().trim().min(1).max(512),
    submissionUrl: z.string().trim().url().max(2048),
    teamName: z.string().trim().min(1).max(256).nullable(),
    memberSeats: z.array(devpostMemberSeatSchema).min(1),
    tracks: z.array(z.string().trim().min(1).max(512)).default([]),
    kind: z.enum(['software', 'hardware']).nullable(),
});

export const devpostImportRequestSchema = z.object({
    hackathonId: z.number().int().positive(),
    checkInEventId: z.number().int().positive(),
    projects: z.array(devpostImportProjectSchema).min(1),
});

// TODO: For matching schemas, maybe we can find a better way to represent them?
export const devpostSeatMatchMethodSchema = z.enum(['email', 'unique_name']);

export const devpostSeatExceptionCodeSchema = z.enum([
    'no_match',
    'ambiguous_name',
    'ambiguous_email',
    'already_on_another_team',
]);

export const devpostSeatMatchResultSchema = z.discriminatedUnion('status', [
    z.object({
        status: z.literal('matched'),
        seat: devpostMemberSeatSchema,
        userId: z.number().int().positive(),
        method: devpostSeatMatchMethodSchema,
    }),
    z.object({
        status: z.literal('exception'),
        seat: devpostMemberSeatSchema,
        code: devpostSeatExceptionCodeSchema,
        candidateUserIds: z.array(z.number().int().positive()).default([]),
    }),
]);

export const devpostImportProjectResultSchema = z.object({
    sourceRow: z.number().int().positive(),
    title: z.string().trim().min(1).max(512),
    submissionUrl: z.string().url().max(2048),
    tracks: z.array(z.string().trim().min(1).max(512)),
    kind: z.enum(['software', 'hardware']).nullable(),
    status: z.enum(['ready', 'needs_review', 'invalid']),
    projectId: z.number().int().positive().optional(),
    teamId: z.number().int().positive().nullable(),
    teamResolution: z.enum(['existing_team', 'create_team', 'review']),
    seatResults: z.array(devpostSeatMatchResultSchema),
    issues: z.array(
        z.object({
            code: z.string().min(1),
            message: z.string().min(1),
        })
    ),
});

export const devpostImportSummarySchema = z.object({
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
    needsReview: z.number().int().nonnegative(),
    invalid: z.number().int().nonnegative(),
});

export const devpostImportPreviewSchema = z.object({
    projects: z.array(devpostImportProjectResultSchema),
    summary: devpostImportSummarySchema,
});

export type DevpostMemberSeat = z.infer<typeof devpostMemberSeatSchema>;
export type DevpostImportProject = z.infer<typeof devpostImportProjectSchema>;
export type DevpostImportRequest = z.infer<typeof devpostImportRequestSchema>;
export type DevpostSeatMatchResult = z.infer<
    typeof devpostSeatMatchResultSchema
>;
export type DevpostImportProjectResult = z.infer<
    typeof devpostImportProjectResultSchema
>;
export type DevpostImportPreview = z.infer<typeof devpostImportPreviewSchema>;
