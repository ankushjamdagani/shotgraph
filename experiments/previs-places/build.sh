#!/bin/zsh
# One round: the model writes a place, then we render it. Usage: build.sh <site> <round>
set -e
SITE=$1; R=$2
HERE=${0:A:h}
WORK=${PLACES_WORK:?set PLACES_WORK to a scratch folder}/$SITE
OUT=$HERE/worlds/$SITE/round-$R
mkdir -p $WORK $OUT
cp $HERE/{kit.js,KIT.md,describe.js} $HERE/sites/$SITE/{brief.md,site.json} $WORK/
RUN=(codex --ask-for-approval never exec --sandbox workspace-write --skip-git-repo-check --color never --cd $WORK)
S=$SECONDS
if [[ $R == 1 ]]; then
  $RUN -o $WORK/reply-$R.md "$(<$HERE/prompts-first.md)" </dev/null >$WORK/log-$R.txt 2>&1
  grep -m1 -oE 'session id: .*' $WORK/log-$R.txt | cut -d' ' -f3 > $WORK/session
else
  PREV=$HERE/worlds/$SITE/round-$((R-1))
  cp $PREV/report.json $WORK/
  VIEWS=$(node -p 'const s=JSON.parse(require("fs").readFileSync(process.argv[1]));[...Object.keys(s.scouts),...s.trackTimes.map(t=>"track "+t.toFixed(2)+" s")].join(", ")' $WORK/site.json)
  LARGE=($(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).large.join(" ")' $WORK/site.json))
  P=$(<$HERE/prompts-next.md)
  P=${P//'{{ROUND}}'/$R}; P=${P//'{{VIEWS}}'/$VIEWS}; P=${P//'{{LARGE}}'/${(j:, :)LARGE}}
  PICS=(-i $PREV/sheet.jpg); for n in $LARGE; do PICS+=(-i $PREV/$n.png); done
  cd $WORK
  $RUN resume $(<$WORK/session) -o $WORK/reply-$R.md $PICS -- "$P" </dev/null >$WORK/log-$R.txt 2>&1
fi
MODEL_S=$((SECONDS-S))
cp $WORK/world.json $OUT/; cp $WORK/reply-$R.md $OUT/reply.md
TOK=$(grep -A1 '^tokens used' $WORK/log-$R.txt | tail -1)
echo "$SITE,$R,$MODEL_S,${TOK//,/}" >> $HERE/worlds/usage.csv
cd $HERE/../..
node experiments/previs-places/capture.mjs --world $OUT/world.json --site $HERE/sites/$SITE --out $OUT --stills --check
echo "round $R of $SITE: model ${MODEL_S}s, tokens $TOK"
