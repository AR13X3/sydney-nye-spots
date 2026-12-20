"""Pessimistic rerun: houses 3 storeys (10.5 m), trees +3 m and 4 m wider. Keeps only views that survive."""
import sys; sys.path.insert(0,'scripts')
import numpy as np; from scipy import ndimage as nd
from viewshed import *
b2=np.where(np.abs(b-7.5)<1e-3,10.5,b).astype(np.float32); c2=nd.maximum_filter(c,3); c2=np.where(c2>0,c2+3,0).astype(np.float32)
top2=np.maximum(g+np.maximum(b2,c2),z['deck']); bl=(b>0)|w; o={}
for n,(lo,la) in TG.items():
    x,y=T.transform(lo,la); o[n]=run(top2,g,bl,int((y1-y)/R),int((x-x0)/R),float(R),8000.,10.)
np.savez('data/vis_stress.npz',**o); print('ok',{k:round(float((v<100).mean()*100),2) for k,v in o.items()})
