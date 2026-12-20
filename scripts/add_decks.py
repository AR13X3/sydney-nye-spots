"""Add elevated road decks missing from ground LiDAR + building data. Heights are top of barrier, m above sea (approximate, erring high)."""
import numpy as np,duckdb,shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from pyproj import Transformer
z=dict(np.load('data/grid.npz')); x0,y1,R=z['origin']; F=Transformer.from_crs(4326,28356,always_xy=True); t=from_origin(x0,y1,R,R)
con=duckdb.connect(); D=np.zeros_like(z['ground'])
def prof(name,ends,crown):
    r=con.sql(f"select wkb from 'data/infrastructure.parquet' where name='{name}' and class='bridge'").fetchall()
    G=[shapely.transform(shapely.from_wkb(bytes(a[0])),lambda c:np.column_stack(F.transform(c[:,0],c[:,1]))) for a in r]; G=[a for a in G if 'Polygon' in a.geom_type]
    for p in G:
        c=shapely.get_coordinates(shapely.minimum_rotated_rectangle(p))[:4]; e=[(np.hypot(*(c[i]-c[i-1])),i) for i in range(4)]; i=max(e)[1]; A,B=c[i-1],c[i]
        if A[0]>B[0]: A,B=B,A
        m=rasterize([(p,1)],D.shape,transform=t,all_touched=True)>0; ii,jj=np.nonzero(m); P=np.column_stack((x0+(jj+.5)*R,y1-(ii+.5)*R)); s=np.clip((P-A)@(B-A)/((B-A)@(B-A)),0,1)
        h=np.where(s<.5,ends[0]+(crown-ends[0])*np.sin(np.pi*s),ends[1]+(crown-ends[1])*np.sin(np.pi*s)); D[ii,jj]=h; print(name,len(ii),'cells',round(float(np.hypot(*(B-A)))),'m long')
prof('Anzac Bridge',(18,24),33); prof('Gladesville Bridge',(34,34),46)
z['deck']=D; np.savez_compressed('data/grid.npz',**z)
