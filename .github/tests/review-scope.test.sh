#!/usr/bin/env bash
# Runs the script of review.yml's scope job on made-up file lists, with a stand-in for gh.
# Needs ruby (to read the YAML).
cd "$(dirname "$0")/../.." || exit 1
w=$(mktemp -d); mkdir "$w/bin"; trap 'rm -rf "$w"' EXIT; bad=0
ruby -ryaml -e 'y=YAML.load_file(".github/workflows/review.yml"); print y["jobs"]["scope"]["steps"].last["run"]' > $w/step.sh || exit 1
printf '#!/usr/bin/env bash\n[ -n "$FAIL" ] && exit 1\nprintf "%%s" "$FILES"\n' > $w/bin/gh; chmod +x $w/bin/gh
t() { : > $w/o; FILES=$2 PATH=$w/bin:$PATH GITHUB_OUTPUT=$w/o REPO=o/r PR=1 bash -e $w/step.sh >/dev/null 2>&1; got=$(sort $w/o | tr '\n' ' '); [ "$got" = "$3" ] && echo "ok   $1" || { echo "FAIL $1: $got"; bad=1; }; }
t "schema source" $'packages/schema/src/a.ts\n' "schema=true seams=true "
t "schema docs only" $'packages/schema/CLAUDE.md\n' "schema=true seams=false "
t "rename out of the schema (both names listed)" $'apps/web/a.ts\npackages/schema/src/a.ts\n' "schema=true seams=true "
t "tests and generated only" $'apps/web/a.test.tsx\napps/web/app/routeTree.gen.ts\npackages/prisma/src/generated/x.ts\n' "schema=false seams=false "
t "test folder only" $'apps/durable-functions/test/fixtures.ts\n' "schema=false seams=false "
t "lint records only" $'apps/web/eslint-suppressions.json\n' "schema=false seams=true "
t "test folder at the root" $'test/a.ts\n' "schema=false seams=false "
t "lint records at the root" $'eslint-suppressions.json\n' "schema=false seams=true "
t "docs only" $'docs/a.md\npackages/schema-x/a.md\n' "schema=false seams=false "
t "tsx" $'apps/web/a.tsx\n' "schema=false seams=true "
FAIL=1 bash -c "PATH=$w/bin:\$PATH GITHUB_OUTPUT=$w/o REPO=o/r PR=1 bash -e $w/step.sh" >/dev/null 2>&1 && { echo "FAIL api error hidden"; bad=1; } || echo "ok   api error fails the job"
exit $bad
