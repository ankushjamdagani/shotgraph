#!/bin/zsh
# The model rebuilds one zone of a saved place. Usage: rebuild.sh <place> <zone> <pictures dir> "<what the owner asked for>"
set -e
PLACE=${1:A}; ZONE=$2; PICS=${3:A}; ASK=$4
HERE=${0:A:h}
WORK=${PLACES_WORK:?set PLACES_WORK to a scratch folder}/zone-$ZONE
mkdir -p $WORK
cp $HERE/{kit.js,KIT.md,describe.js} $PLACE/{source.json,brief.md,site.json} $WORK/
BOUNDS=$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(JSON.stringify(m.zones.find(z=>z.id===process.argv[2]).bounds))' $PLACE/manifest.json $ZONE)
BUDGET=$(node $HERE/place.mjs cost $PLACE --zone $ZONE)
P=$(<$HERE/prompts-zone.md)
P=${P//'{{ZONE}}'/$ZONE}; P=${P//'{{ASK}}'/$ASK}; P=${P//'{{BOUNDS}}'/$BOUNDS}; P=${P//'{{BUDGET}}'/$BUDGET}
ARGS=(-i $PICS/sheet.jpg); for n in $(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).large.join(" ")' $WORK/site.json); do ARGS+=(-i $PICS/$n.png); done
S=$SECONDS
codex --ask-for-approval never exec --sandbox workspace-write --skip-git-repo-check --color never --cd $WORK -o $WORK/reply.md $ARGS -- "$P" </dev/null >$WORK/log.txt 2>&1
TOK=$(grep -A1 '^tokens used' $WORK/log.txt | tail -1)
echo "zone-$ZONE,1,$((SECONDS-S)),${TOK//,/}" >> $HERE/worlds/usage.csv
echo "model $((SECONDS-S))s, tokens $TOK, proposal: $WORK/proposal.json"
