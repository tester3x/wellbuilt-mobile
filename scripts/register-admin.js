// Legacy anonymous RTDB admin bootstrap is disabled.
// Use the governed authenticated administrator provisioning workflow.
// Deliberately no credential, environment bypass, network request or data write.
console.error('BLOCKED: legacy administrator bootstrap is not supported. Use governed administrator provisioning.');
process.exitCode = 1;
