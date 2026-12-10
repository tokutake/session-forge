// 自動マージの関門: 人間の代わりに、マージしてよいかを決める。
// 条件を満たせば "merge"、満たさなければ "fix"(AI に差し戻し)、
// 慎重に扱う領域に触れていれば "human"(人間の確認待ち)を返す。

export const DEFAULT_POLICY = {
  requireChecks: true,       // CI(テスト・型・lint)がすべて成功
  requireAiReview: true,     // 作った AI とは別の AI のレビューで承認
  maxChangedLines: 800,      // 大きすぎる変更は分割させる
  // 最初のうちは人間の確認を残す領域
  humanPaths: [/^auth\//, /^billing\//, /(^|\/)ledger/, /permissions?/, /^\.github\/workflows\//, /secret/i],
};

export function decideMerge(pr, policy = DEFAULT_POLICY) {
  const reasons = [];
  const touched = pr.files ?? [];

  const sensitive = touched.filter((f) => policy.humanPaths.some((re) => re.test(f.path)));
  if (sensitive.length) {
    return { action: "human", reasons: [`sensitive paths: ${sensitive.map((f) => f.path).join(", ")}`] };
  }

  if (policy.requireChecks) {
    const failed = (pr.checks ?? []).filter((c) => c.status !== "success");
    if (!pr.checks?.length) reasons.push("no checks ran");
    if (failed.length) reasons.push(`checks not passing: ${failed.map((c) => c.name).join(", ")}`);
  }
  if (policy.requireAiReview) {
    const review = pr.aiReview;
    if (!review) reasons.push("no AI review");
    else if (review.reviewer === pr.author) reasons.push("reviewer must differ from author");
    else if (review.verdict !== "approve") reasons.push(`AI review: ${review.verdict}`);
  }
  const lines = touched.reduce((n, f) => n + (f.additions ?? 0) + (f.deletions ?? 0), 0);
  if (lines > policy.maxChangedLines) reasons.push(`too large: ${lines} lines`);

  return reasons.length ? { action: "fix", reasons } : { action: "merge", reasons: [] };
}
