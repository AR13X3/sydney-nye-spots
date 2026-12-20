"""Tree canopy height: Meta/WRI 1 m global map, read as a ~2 m window."""
import rasterio,numpy as np
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds
from rasterio.enums import Resampling
from concurrent.futures import ThreadPoolExecutor
B=(151.10,-33.93,151.30,-33.78)
def g(k):
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIPLEX='YES',GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES',GDAL_NUM_THREADS='4'):
        with rasterio.open(f'/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{k}.tif') as d:
            b=transform_bounds('EPSG:4326',d.crs,*B); x=d.bounds
            b=(max(b[0],x[0]),max(b[1],x[1]),min(b[2],x[2]),min(b[3],x[3]))
            w=from_bounds(*b,d.transform).round_offsets().round_lengths(); s=(int(w.height/2),int(w.width/2))
            print(k,d.shape,d.crs,d.overviews(1),s,flush=True)
            a=d.read(1,window=w,out_shape=s,resampling=Resampling.average)
            t=d.window_transform(w)*rasterio.Affine.scale(w.width/s[1],w.height/s[0])
            with rasterio.open(f'data/chm_{k}.tif','w',driver='GTiff',height=s[0],width=s[1],count=1,dtype=a.dtype,crs=d.crs,transform=t,compress='deflate') as o:o.write(a,1)
            return k,float(a.max()),float((a>3).mean())
with ThreadPoolExecutor(2) as p: print(list(p.map(g,['311230132','311230133'])))
