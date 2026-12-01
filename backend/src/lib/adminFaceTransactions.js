export async function runAndDeleteIdAnalyzerTransaction(
  operation,
  call,
  deleteTransaction,
  onDeleteFailure,
  onMissingTransaction,
) {
  let response;
  try {
    response = await call();
    return response;
  } finally {
    if (typeof response?.transactionId === 'string' && response.transactionId) {
      try {
        await deleteTransaction(response.transactionId);
      } catch (error) {
        onDeleteFailure(error);
      }
    } else if (response !== undefined) {
      onMissingTransaction(operation);
    }
  }
}
