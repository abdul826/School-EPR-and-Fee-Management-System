/**
 * Runs `work(session)` in a MongoDB transaction on the shared client
 * (school DB handles share the platform connection's client).
 */
export async function withTransaction(ctx, work) {
  const session = await ctx.platformConnection.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
