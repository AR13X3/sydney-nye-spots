"""Ground elevation: Geoscience Australia 5 m LiDAR DEM, fetched as small WCS tiles."""
import requests, numpy as np, rasterio
from rasterio.merge import merge
from rasterio.io import MemoryFile
from concurrent.futures import ThreadPoolExecutor
W,S,E,N=151.10,-33.93,151.30,-33.78; nx,ny=4,3
U="https://services.ga.gov.au/gis/services/DEM_LiDAR_5m_2025/MapServer/WCSServer"
def get(t):
    i,j=t; dx,dy=(E-W)/nx,(N-S)/ny
    b=(W+i*dx,S+j*dy,W+(i+1)*dx,S+(j+1)*dy)
    for k in range(3):
        r=requests.get(U,params=dict(service='WCS',version='1.0.0',request='GetCoverage',coverage='1',CRS='EPSG:4283',BBOX=','.join(map(str,b)),WIDTH=926,HEIGHT=1113,FORMAT='GeoTIFF'),timeout=40)
        if r.content[:2] in(b'II',b'MM'): return r.content
    raise SystemExit(r.text[:600])
with ThreadPoolExecutor(4) as p: c=list(p.map(get,[(i,j) for i in range(nx) for j in range(ny)]))
ds=[MemoryFile(x).open() for x in c]; m,t=merge(ds)
pr=ds[0].profile; pr.update(height=m.shape[1],width=m.shape[2],transform=t,driver='GTiff',compress='deflate')
with rasterio.open('data/dem.tif','w',**pr) as d: d.write(m)
a=m[0]; print('DEM',a.shape,pr['crs'],pr['nodata'],np.percentile(a,[0,5,50,95,100]))
