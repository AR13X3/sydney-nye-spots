"""Fuse ground, buildings and tree canopy into one 4 m obstacle surface (MGA zone 56)."""
import numpy as np,rasterio,duckdb,shapely
from rasterio.warp import reproject,Resampling
from rasterio.transform import from_origin
from rasterio.features import rasterize
from pyproj import Transformer
R=4; T=Transformer.from_crs(4326,28356,always_xy=True)
x0,y1=T.transform(151.102,-33.785); x1,y0=T.transform(151.298,-33.927)
x0,y1=np.floor(x0),np.ceil(y1); nx,ny=int((x1-x0)/R),int((y1-y0)/R); t=from_origin(x0,y1,R,R)
def warp(p,rs,fill):
    o=np.full((ny,nx),fill,np.float32)
    with rasterio.open(p) as d: reproject(rasterio.band(d,1),o,dst_transform=t,dst_crs='EPSG:28356',resampling=rs,dst_nodata=fill)
    return o
raw=warp('data/dem.tif',Resampling.bilinear,0); g=np.maximum(raw,0)
can=np.maximum(warp('data/chm_311230132.tif',Resampling.bilinear,0),warp('data/chm_311230133.tif',Resampling.bilinear,0))
r=duckdb.sql("select height,num_floors,wkb,coalesce(class,'') from 'data/buildings.parquet'").fetchall()
# Machine-estimated heights run far too low (15 floors listed as 6.8 m), so floors and building type set a minimum.
SMALL=('garage','garages','shed','shelter','service','carport','roof','toilets','kiosk','hut')
def H(a,b,c): return max(a or 0,b*3.2+1 if b else 0,3.5 if c in SMALL else 10.0 if c=='apartments' else 7.5)
h=np.array([H(a,b,c) for a,b,_,c in r],np.float32)
ge=shapely.from_wkb([bytes(x[2]) for x in r]); ge=shapely.transform(ge,lambda c:np.column_stack(T.transform(c[:,0],c[:,1])))
o=np.argsort(h); b=rasterize(((ge[i],float(h[i])) for i in o),(ny,nx),transform=t,dtype='float32',all_touched=False)
can[(can<2.5)|(b>0)]=0
# Infill: private land with no mapped building within 10 m is assumed to hold a two-storey house (the footprint data has holes).
from scipy import ndimage as nd
def poly(f,w,buf=0):
    q=duckdb.sql(f"select wkb from 'data/{f}.parquet' where {w}").fetchall(); e=shapely.from_wkb([bytes(x[0]) for x in q]); e=shapely.transform(e,lambda c:np.column_stack(T.transform(c[:,0],c[:,1])))
    e=shapely.buffer(e,buf) if buf else e[[x.geom_type.endswith('Polygon') for x in e]]; return rasterize(((x,1) for x in e),(ny,nx),transform=t,dtype='uint8',all_touched=True)>0
openland=poly('land_use',"class in ('park','pitch','recreation_ground','nature_reserve','grass','garden','playground','golf_course','fairway','green','rough','bunker','tee','track','cemetery','school','pedestrian','plaza','dog_park','railway','marina','construction','military','flowerbed')")
road=poly('segment',"subtype='road' and class in ('residential','tertiary','secondary','primary','trunk','motorway','living_street','unclassified','pedestrian')",9)|poly('segment',"subtype='rail'",10)|poly('segment',"subtype='road' and class in ('footway','path','steps','cycleway','service','unknown','track')",3)
near=nd.distance_transform_edt(b==0)*R<10
fill=~openland&~road&~near&(can==0)&(raw>1.5); b[fill]=7.5; print('infilled %.1f%% of cells'%(fill.mean()*100))
# raw DEM is 0 or below over the harbour
water=(raw<=0.25)
np.savez_compressed('data/grid.npz',ground=g.astype(np.float32),bld=b,fill=fill,can=can.astype(np.float32),water=water,origin=np.array([x0,y1,R]))
print('grid',g.shape,'building cells %.1f%% canopy %.1f%% water %.1f%%'%((b>0).mean()*100,(can>0).mean()*100,water.mean()*100),'measured heights %.0f%%'%(100*np.mean([bool(a[0] or a[1]) for a in r])))
def at(lon,lat):
    x,y=T.transform(lon,lat); return int((y1-y)/R),int((x-x0)/R)
for n,lo,la in [('Observatory Hill',151.2047,-33.8592),('Dudley Page Reserve',151.2797,-33.8680),('Opera House',151.2153,-33.8568),('Bridge mid',151.2107,-33.8523),('Balls Head',151.1960,-33.8470)]:
    i,j=at(lo,la); s=np.s_[i-5:i+6,j-5:j+6]; print(n,'ground %.1f'%g[i,j],'bldg max %.0f'%b[s].max(),'canopy max %.0f'%can[s].max())
