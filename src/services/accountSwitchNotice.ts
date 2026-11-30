/** Only display names, never tokens or stored payloads, enter this notice. */
export function accountSwitchNotice(savedName: string, incomingName: string): string {
  const oldName = savedName.trim() || 'the previous account';
  const nextName = incomingName.trim() || 'another account';
  return `Mobile has saved work for ${oldName}. Suite is signed in as ${nextName}. Return to Suite and sign in as ${oldName} to finish sending that work. Nothing has been deleted or moved.`;
}
