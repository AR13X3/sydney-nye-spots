# several screenshots at once: views.sh <page> <prefix> <size> then lines on stdin: name|wait after ms|js
page="$1"; pre="$2"; size="$3"; SP="data/shots"; mkdir -p "$SP"
while IFS='|' read -r name w js; do node scripts/shot.mjs "$page" "$SP/$pre$name.png" "$size" 1500 "for(let i=0;i<80&&!(window.M&&M.info&&window.L!==0);i++)await new Promise(r=>setTimeout(r,250));await new Promise(r=>setTimeout(r,400));$js" "$w" 2>&1 | grep -v -E "favicon|^saved" & done; wait
