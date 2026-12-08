// next/cache needs a request store; unit tests call routers directly.
vi.mock('next/cache', () => ({
    revalidateTag: vi.fn(),
    revalidatePath: vi.fn(),
    unstable_cache: vi.fn((fn: unknown) => fn),
}));
