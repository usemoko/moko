export function claimKind(claim: {
  uncertain?: boolean | undefined
  work?: 'independent' | 'assisted'
}): 'independent' | 'assisted' | 'uncertain' {
  if (claim.uncertain === true) {
    return 'uncertain'
  }
  return claim.work ?? 'independent'
}
