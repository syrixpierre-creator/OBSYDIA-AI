let owner: string | null = null;

export function claimSlot(name: string) {
  if (owner && owner !== name) return false;
  owner = name;
  return true;
}

export function releaseSlot(name: string) {
  if (owner === name) owner = null;
}

export function slotBusy(name: string) {
  return owner !== null && owner !== name;
}
