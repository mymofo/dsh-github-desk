
export function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/github-desk',
      handler: guardedHandle,
      auth: 'required',
    })
    return () => {
      if (typeof dispose === 'function') dispose()
      try { githubAgent.destroy() } catch (error) {}
    }
  }, 'github-desk: routes')
}

export const __testing = {
  collectFiles, guardedHandle, mergeValidatedProfile, saveConfig, readConfig, readConfigDetailed, inspectProject, lookupMarketStatus,
  isValidRepoPart, isValidBranchName, isLocalAbsolutePath, isValidPackageName, isValidPackageVersion, readRegularFileBounded, makeLazyModuleLoader,
  httpsFetch, isSameOrigin, githubHttpError, retryAfterSeconds, pushProject, previewPush, handlePushPreview, handleStatus, handlePush, handlePushCancel, handlePushStatus,
  handleRepos, handleBranches, handleCommits, handleToken, ghPagedList, githubAgent, ghFailureHttpStatus, gh,
  isSensitiveFileName, sizedAvatarUrl, sniffImageType, gitBlobSha,
  pushJobs, pendingPushCancels,
  setSecretStoreForTests(store) { secretStore = store; tokenCache = null; statusVerifyCache = null },
}
