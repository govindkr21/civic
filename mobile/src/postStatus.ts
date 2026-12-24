/** What to tell the user after they press Post. Nothing goes on the feed before the AI has checked it. */
export function postOutcome(status: string): { title: string; body: string; refused: boolean } {
  switch (status) {
    case 'published': case 'verified': case 'action_in_progress': case 'resolved':
      return { title: 'Verified and posted', body: 'The AI confirmed this is a civic problem. Your report is live.', refused: false };
    case 'rejected':
      return { title: 'Not posted', body: 'The AI could not recognise a civic problem in this report, so it was not posted. Take a clear photo of the problem itself and try again.', refused: true };
    case 'flagged_for_review':
      return { title: 'Not posted yet', body: 'The AI could not confirm this is a civic problem, so it was not posted to the feed or to X. It was sent to an admin to review. You will be notified.', refused: true };
    default:   // 'verifying'
      return { title: 'Verifying your report', body: 'It is saved. It will appear on the feed only after the AI check passes. We will notify you.', refused: false };
  }
}
