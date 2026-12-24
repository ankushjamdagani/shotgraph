#!/bin/zsh
# A model turns <dir>/input.json into plan.json, and gets the checker's problems back until none are left.
# Usage: plan.sh <dir> [attempts]
set -e
HERE=${0:A:h}; DIR=${1:A}; MAX=${2:-4}
WORK=${PLACES_WORK:?set PLACES_WORK to a scratch folder}/plan-${DIR:t}
mkdir -p $WORK; cp $DIR/input.json $WORK/
RUN=(codex --ask-for-approval never exec --sandbox workspace-write --skip-git-repo-check --color never --cd $WORK)
for n in {1..$MAX}; do
  S=$SECONDS
  if [[ $n == 1 ]]; then
    $RUN -o $WORK/reply-1.md "$(<$HERE/prompts-plan.md)" </dev/null >$WORK/log-1.txt 2>&1
    grep -m1 -oE 'session id: .*' $WORK/log-1.txt | cut -d' ' -f3 > $WORK/session
  else
    cd $WORK
    $RUN resume $(<$WORK/session) -o $WORK/reply-$n.md "plan.json was checked. Fix every problem below, keep what works, and look for the same mistake in other shots. Change the camera, marks or place, whichever serves the shot best.

$(<$WORK/problems.txt)" </dev/null >$WORK/log-$n.txt 2>&1
  fi
  cp $WORK/plan.json $DIR/plan.json; cp $WORK/plan.json $WORK/plan-$n.json
  TOK=$(grep -A1 '^tokens used' $WORK/log-$n.txt | tail -1)
  OK=0; node $HERE/plan.mjs check $DIR >$WORK/problems.txt 2>&1 && OK=1
  echo "plan-${DIR:t},$n,$((SECONDS-S)),${TOK//,/}" >> $HERE/worlds/usage.csv
  echo "attempt $n: $((SECONDS-S))s, tokens $TOK, problem lines $([[ $OK == 1 ]] && echo 0 || grep -c . $WORK/problems.txt)"
  [[ $OK == 1 ]] && exit 0
done
echo "problems left:"; cat $WORK/problems.txt; exit 1
