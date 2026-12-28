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
    kind: z.enum(['software', 'hardware']).nullable(),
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
        code: z.enum(['no_match', 'ambiguous_email', 'ambiguous_name']),
        candidateUserIds: z.array(z.number().int().positive()).default([]),
    }),
]);

export type DevpostMemberSeat = z.infer<typeof devpostMemberSeatSchema>;
export type DevpostImportProject = z.infer<typeof devpostImportProjectSchema>;
export type DevpostSeatMatchResult = z.infer<
    typeof devpostSeatMatchResultSchema
>;
