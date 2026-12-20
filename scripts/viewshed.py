"""For each 4 m cell: lowest visible height (m above sea) over each launch point, from eye level 1.65 m.
Includes earth curvature with standard refraction. Runs on all but two CPU threads."""
import numpy as np,numba as nb,os,time
from pyproj import Transformer
nb.set_num_threads(max(1,nb.config.NUMBA_DEFAULT_NUM_THREADS-2))
z=np.load('data/grid.npz'); g,b,c,w=z['ground'],z['bld'],z['can'],z['water']; x0,y1,R=z['origin']
top=np.maximum(g+np.maximum(b,c),z['deck']); T=Transformer.from_crs(4326,28356,always_xy=True)
# Barge points are estimates (+-200 m) digitised from the official NSW Maritime 2026 exclusion-zone map.
TG={'bridge':(151.2107,-33.8523),'opera':(151.2153,-33.8568),'b_goat':(151.2019,-33.8528),'b_fort':(151.2215,-33.8544),
    'b_clark':(151.2420,-33.8589),'b_cockatoo':(151.1777,-33.8460)}
@nb.njit(parallel=True,fastmath=True,cache=True)
def run(top,g,blocked,ti,tj,R,maxd,skip):
    ny,nx=g.shape; out=np.full((ny,nx),np.float32(9999)); K=(1-0.13)/(2*6371000.)
    for i in nb.prange(ny):
        for j in range(nx):
            if blocked[i,j]: continue
            di,dj=ti-i,tj-j; D=np.sqrt(di*di+dj*dj)*R
            if D>maxd or D<60: continue
            e=g[i,j]+1.65; n=int(max(abs(di),abs(dj))); s=D/n; m=-1.0
            end=n-int(40/s)                       # ignore the structure/barge itself
            for k in range(max(1,int(skip/s)),end):
                f=k/n; d=k*s; h=top[int(i+di*f+.5),int(j+dj*f+.5)]-d*d*K
                a=(h-e)/d
                if a>m: m=a
            v=e+m*D+D*D*K; out[i,j]=v if v>0 else 0
    return out
if __name__=='__main__':
    blocked=(b>0)|w; o={}; t0=time.time()
    for n,(lo,la) in TG.items():
        x,y=T.transform(lo,la); o[n]=run(top,g,blocked,int((y1-y)/R),int((x-x0)/R),float(R),10500.,6.)
        print(n,'%.1fs'%(time.time()-t0),'cells seeing down to 100 m: %.2f%%'%((o[n]<100).sum()/(~blocked).sum()*100),flush=True)
    np.savez('data/vis.npz',**o)
