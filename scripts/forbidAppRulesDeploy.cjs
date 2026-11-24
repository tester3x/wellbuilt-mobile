// App-local compatibility rules are emulator/reference inputs, not release authority.
// No environment-variable bypass; publish only a coordinated canonical backend
// rules revision after compatibility and synthetic emulator acceptance.
console.error('BLOCKED: do not deploy app-local Firebase rules. Use the coordinated canonical backend rules release. No live rules were changed.');
process.exitCode = 1;
