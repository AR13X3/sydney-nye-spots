# 28 page checks (ft.js) at one window size: bash scripts/ft.sh 1440x900. Needs node scripts/serve.mjs running.
size="${1:-1440x900}"; mkdir -p data/shots
node scripts/shot.mjs "http://localhost:8124/index.html?still" "data/shots/ft$size.png" "$size" 1500 "for(let i=0;i<80&&!(window.M&&M.info);i++)await new Promise(r=>setTimeout(r,250));await new Promise(r=>setTimeout(r,500));$(cat scripts/ft.js)" 10 2>&1 | grep -v -E "favicon|^saved" | cut -c1-2500
