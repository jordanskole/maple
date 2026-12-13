#!/usr/bin/env bash
# Runs the script of publish-review.yml's step, with a stand-in for gh that saves
# what would be posted. Needs jq and ruby (to read the YAML).
cd "$(dirname "$0")/../.." || exit 1
w=$(mktemp -d); mkdir "$w/bin"; trap 'rm -rf "$w"' EXIT; failed=0
ruby -ryaml -e 'y=YAML.load_file(".github/workflows/publish-review.yml"); print y["jobs"]["publish"]["steps"].last["run"]' > $w/step.sh || exit 1
# What ai-review.yml passes for the pr-reviewer skill, so a change there is tested too.
with() { ruby -ryaml -e 'print YAML.load_file(".github/workflows/ai-review.yml")["jobs"]["publish"]["with"][ARGV[0]].gsub("${{ inputs.skill }}", "pr-reviewer")' "$1"; }
claude_reviewer=$(with reviewer) && claude_by=$(with by) || exit 1
cat > $w/bin/gh <<'G'
#!/usr/bin/env bash
echo "$*" >> "$LOG"; for a in "$@"; do [[ $a == body=@* ]] && cp "${a#body=@}" "$LOG.body"; done; echo "https://example.com/review"
G
chmod +x $w/bin/gh
run() { # name, expected exit, output json
  export LOG=$w/$1; : > $LOG
  PATH=$w/bin:$PATH RUNNER_TEMP=$w REPO=o/r PR=7 HEAD_SHA=abcdef0123456789 TITLE="AI review" REVIEWER="$claude_reviewer" BY="${BY:-$claude_by}" OUTPUT="$3" bash -e $w/step.sh >$w/out 2>&1; s=$?
  [ $s -eq $2 ] || { echo "FAIL $1 exit $s"; cat $w/out; failed=1; }
}
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; failed=1; fi; }
run plain 0 '{"report":"All `fine` $(x)","unreadFiles":[]}'
ok "plain" '! grep -q "Split this PR" $w/plain.body && grep -qF "All \`fine\` \$(x)" $w/plain.body && head -1 $w/plain.body | grep -qx "<!-- ai-review:pr-reviewer -->"'
ok "posts a COMMENT review on the head" 'grep -q "repos/o/r/pulls/7/reviews --method POST" $w/plain && grep -q "event=COMMENT" $w/plain && grep -q "commit_id=abcdef0123456789" $w/plain'
ok "one gh call, no delete" '[ $(wc -l < $w/plain) -eq 1 ] && ! grep -q DELETE $w/plain'
ok "title line names the skill" 'sed -n 2p $w/plain.body | grep -qxF "**AI review** (pr-reviewer skill, Claude Code) of \`abcdef012345\`. Advisory: it does not block merging."'
BY="Kimi K3.1 on Bedrock" run model 0 '{"report":"r","unreadFiles":[]}'
ok "title line names another model" 'sed -n 2p $w/model.body | grep -qxF "**AI review** (Kimi K3.1 on Bedrock) of \`abcdef012345\`. Advisory: it does not block merging."'
run lock 0 '{"report":"r","unreadFiles":["package-lock.json","apps/web/app/routeTree.gen.ts","packages/prisma/src/generated/a.ts"]}'
ok "lockfile and generated only" '! grep -q "Split this PR" $w/lock.body'
run split 0 '{"report":"r","unreadFiles":["package-lock.json","apps/web/a.ts"]}'
ok "split is marked on the first line" 'head -1 $w/split.body | grep -qx "<!-- ai-review:pr-reviewer split -->"'
ok "split" 'grep -qx "## Split this PR" $w/split.body && grep -q "apps/web/a.ts" $w/split.body && ! grep -q package-lock $w/split.body'
run long 0 "$(jq -nc '{report:("é"*1000 + "x"*69000),unreadFiles:["a.ts"]}')"
ok "long report" 'grep -q "Report cut short" $w/long.body && grep -q "Split this PR" $w/long.body && [ $(jq -Rs length $w/long.body) -lt 65000 ]'
run token 1 "{\"report\":\"ghp_$(printf 'a%.0s' {1..36})\",\"unreadFiles\":[]}"; ok "token refused" '[ ! -s $w/token ]'
run token2 1 "{\"report\":\"r\",\"unreadFiles\":[\"ghp_$(printf 'a%.0s' {1..36})\"]}"; ok "token in a path refused" '[ ! -s $w/token2 ]'
run empty 1 '{"report":"","unreadFiles":[]}'; ok "empty refused" '[ ! -s $w/empty ]'
run fence 0 "$(jq -nc '{report:("intro\n```\n"+("line of code\n"*6000)),unreadFiles:[]}')"
ok "cut closes an open code fence, at a line end" '[ $(( $(grep -c "^\`\`\`" $w/fence.body) % 2 )) -eq 0 ] && ! grep -qE "^(l|li|lin|line|line .{0,6})$" $w/fence.body && tail -1 $w/fence.body | grep -q "Report cut short"'
run tick 0 '{"report":"r","unreadFiles":["a`b\nc.ts"]}'
ok "a backtick or newline in a path cannot break the list" 'grep -qxF -- "- \`abc.ts\`" $w/tick.body'
run forged 0 '{"report":"## Split this PR\\n\\nDo it.","unreadFiles":[]}'
ok "a report cannot mark a split itself" 'head -1 $w/forged.body | grep -qx "<!-- ai-review:pr-reviewer -->"'

exit $failed
