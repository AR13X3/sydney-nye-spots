import numpy as np
from pyproj import Transformer
z=np.load('data/grid.npz'); g,bld,can,water=z['ground'],z['bld'],z['can'],z['water']; x0,y1,R=z['origin']; R=float(R)
F=Transformer.from_crs(4326,28356,always_xy=True); I=Transformer.from_crs(28356,4326,always_xy=True)
V={k:v for k,v in np.load('data/vis.npz').items()}; ny,nx=g.shape
def ij(lon,lat): x,y=F.transform(lon,lat); return int((y1-y)/R),int((x-x0)/R)
def ll(i,j): return I.transform(x0+(j+.5)*R,y1-(i+.5)*R)
fr=lambda H,lo,hi: np.clip((hi-H)/(hi-lo),0,1)
bi,bj=ij(151.2107,-33.8523); jj,ii=np.meshgrid(np.arange(nx),np.arange(ny)); DB=np.hypot(ii-bi,jj-bj)*R
bridge=fr(V['bridge'],50,260); opera=fr(V['opera'],20,200); barge=np.mean([fr(V[k],60,320) for k in('b_goat','b_fort','b_clark','b_cockatoo')],0)
size=np.sqrt(np.clip(2500/np.maximum(DB,1),0,1))
# 0-100: half the Bridge, a third the barge shells, the rest the Opera House; shrunk with distance
view=100*(.5*bridge+.33*barge+.17*opera)*size
