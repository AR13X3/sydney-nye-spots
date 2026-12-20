"""Night scale model data: real building outlines (city.json) and 4 m ground textures (tex/*.webp). Units: metres from the Bridge."""
import sys,json,os,gzip,base64; sys.path.insert(0,'scripts')
from common import *
import duckdb,shapely
from scipy import ndimage as nd
from rasterio.features import rasterize
from rasterio.transform import from_origin
from PIL import Image,ImageDraw
cx,cy=F.transform(151.2107,-33.8523); W,E_,S,N=-6400,8000,-6600,5200; k=6
j0,j1=int((cx+W-x0)/R),int((cx+E_-x0)/R); i0,i1=int((y1-cy-N)/R),int((y1-cy-S)/R)
ny2,nx2=(i1-i0)//k,(j1-j0)//k; i1,j1=i0+ny2*k,j0+nx2*k; cut=lambda a:a[i0:i1,j0:j1]; cell=lambda a:a.reshape(ny2,k,nx2,k)
X0,Y1=float(x0+j0*R-cx),float(y1-i0*R-cy); H_,W_=ny2*k,nx2*k; tr=from_origin(x0,y1,R,R)
con=duckdb.connect()
def geo(q): return [shapely.transform(shapely.from_wkb(bytes(a[-1])),lambda c:np.column_stack(F.transform(c[:,0],c[:,1]))) for a in con.sql(q).fetchall()]
# water, with wharves counted as land
wg=geo("select wkb from 'data/water.parquet'"); wm=rasterize([(a,1) for a in wg if a.geom_type.endswith('Polygon')],(ny,nx),transform=tr,dtype='uint8')>0
pub=np.load('data/pub.npz')['pub']; st=np.load('data/vis_stress.npz')['bridge']
vw=cut(wm)&(cut(g)<4); old=nd.binary_opening(cut(water)&~vw,iterations=3); lab,n=nd.label(old); sz=nd.sum(old,lab,range(1,n+1)); Wt=vw|np.isin(lab,1+np.flatnonzero(sz>400))   # mapped outlines first, big gaps from the height data
Wt=nd.binary_closing(Wt,iterations=1)|Wt; lab,n=nd.label(~Wt); sz=nd.sum(~Wt,lab,range(1,n+1)); Wt|=np.isin(lab,1+np.flatnonzero(sz<40))
pier=rasterize([(a,1) for a in geo("select wkb from 'data/infrastructure.parquet' where class='pier'") if a.geom_type.endswith('Polygon')],(ny,nx),transform=tr,dtype='uint8',all_touched=False)>0; Wt&=~cut(pier)
sdf=nd.gaussian_filter(nd.distance_transform_edt(~Wt)-nd.distance_transform_edt(Wt),.9)*R   # + on land, metres
os.makedirs('site/tex',exist_ok=True)
def save(n,a,q,div=1):
    im=Image.fromarray(np.clip(a,0,255).astype(np.uint8)); im=im.resize((W_//div,H_//div),Image.LANCZOS) if div>1 else im; im.save(f'site/tex/{n}.webp',quality=q,method=6); print(n,im.size,os.path.getsize(f'site/tex/{n}.webp')//1024,'KB')
save('shore',128+sdf*4,82)
# streets: brighter for bigger roads
wid=dict(motorway=(9,255),trunk=(8,240),primary=(6.5,220),secondary=(5.5,180),tertiary=(4.5,140),residential=(3,78),unclassified=(3,78),living_street=(2.5,70),pedestrian=(3.5,90),service=(2,34),standard_gauge=(2,44),light_rail=(2,44),footway=(1.2,22),path=(1.2,20),cycleway=(1.4,26))
Q=3; im=Image.new('L',(W_*Q,H_*Q)); dr=ImageDraw.Draw(im)
rows=con.sql("select class,coalesce(name,''),wkb from 'data/segment.parquet'").fetchall()
for c in sorted(wid,key=lambda c:wid[c][1]):
    w,v=wid[c]
    for a in rows:
        if a[0]!=c or 'unnel' in a[1] or a[1].startswith(('M8 Motorway','M4 East','Western Harbour')): continue
        for p in shapely.get_parts(shapely.from_wkb(bytes(a[2]))):
            if p.geom_type!='LineString': continue
            q=shapely.get_coordinates(p); x,y=F.transform(q[:,0],q[:,1]); dr.line(list(zip((np.array(x)-cx-X0)/R*Q,(Y1-np.array(y)+cy)/R*Q)),fill=v,width=max(1,round(w/R*Q)),joint='curve')
rd=np.asarray(im.resize((W_,H_),Image.BOX)).astype(np.float32); glow=nd.gaussian_filter(rd,4)*1.1+nd.gaussian_filter(rd,14)*.9; save('streets',np.maximum(rd,0)*.85+glow*.55,74)
# parks and trees
lu=geo("select wkb from 'data/land_use.parquet' where class in('park','grass','garden','golf_course','nature_reserve','recreation_ground','pitch','green','fairway','cemetery')"); pk=cut(rasterize([(a,1) for a in lu if a.geom_type.endswith('Polygon')],(ny,nx),transform=tr,dtype='uint8'))
save('green',nd.gaussian_filter(np.minimum(1,pk*.45+np.clip(cut(can)/14,0,1)*.75),.7)*255,72,2)
# public land that can see the Bridge
hv=np.where(pub&(V['bridge']<134),view,0); hv=cut(hv)*~Wt; cv=np.clip(hv/55,0,1)**.6*(hv>0); lab,n=nd.label(cv>0); sz=nd.sum(cv>0,lab,range(1,n+1)); cv[np.isin(lab,1+np.flatnonzero(sz<6))]=0
save('sees',nd.gaussian_filter(cv,.8)*255,78)
# soft shadow and crevice shading from building heights
con_b=con.sql("select height,num_floors,coalesce(class,''),wkb from 'data/buildings.parquet'").fetchall(); ge=shapely.from_wkb([bytes(a[3]) for a in con_b]); ge=shapely.transform(ge,lambda c:np.column_stack(F.transform(c[:,0],c[:,1]))-[cx,cy]); ar=shapely.area(ge); b=shapely.bounds(ge)
bh=np.array([max(a[0] or 0,a[1]*3.2+1 if a[1] else 0,10 if a[2]=='apartments' else 7.5) for a in con_b])
ok=(b[:,0]>X0+12)&(b[:,2]<X0+W_*R-12)&(b[:,1]>Y1-H_*R+12)&(b[:,3]<Y1-12)&(ar>np.where((b[:,0]>-5000)&(b[:,0]<4500)&(b[:,1]>-4600)&(b[:,1]<3600),60,110))&(np.hypot((b[:,0]+b[:,2])/2-430,(b[:,1]+b[:,3])/2+500)>110)
for cx_,cy_,cr_ in((1384,-266,60),(-128,-2020,24),(-63,403,17)): ok&=np.hypot((b[:,0]+b[:,2])/2-cx_,(b[:,1]+b[:,3])/2-cy_)>cr_   # Fort Denison, Sydney Tower, Luna Park: modelled by hand
for px_,py_ in((-121,-251),(139,248)): ok&=np.hypot((b[:,0]+b[:,2])/2-px_,(b[:,1]+b[:,3])/2-py_)>55   # the Bridge pylons are modelled by hand
d=np.zeros((H_,W_),np.float32); o=np.argsort(bh); d=rasterize([(ge[q],bh[q]) for q in o if ok[q]],(H_,W_),transform=from_origin(X0,Y1,R,R),dtype='float32'); d=np.maximum(d,cut(can).astype(np.float32)*.7)
ao=1-np.clip((nd.gaussian_filter(d,3)*.9+nd.gaussian_filter(d,9)*.6-d*.5)/26,0,.6); sh=np.zeros_like(d)
for s in range(1,40): sh=np.maximum(sh,np.roll(np.roll(d,s,0),s,1)-s*R*1.414*.8)   # light from the upper left (north-west)
save('shade',ao*(1-.45*np.clip(nd.gaussian_filter(sh,.8)/5,0,1))*255,72)
# terrain: land heights continue a little past the shore so the crisp shoreline comes from the texture
Gc=cut(g); lw=(~Wt).astype(np.float32); G=cell(Gc*lw).sum((1,3))/np.maximum(cell(lw).sum((1,3)),1); L=cell(lw).mean((1,3))>0; idx=nd.distance_transform_edt(~L,return_distances=False,return_indices=True); near=nd.binary_dilation(L,iterations=3)
Z=np.where(L,np.maximum(G,1.2),np.where(near,np.minimum(G[tuple(idx)],2.5),0)); terr=np.round(np.clip(Z,0,127)*2).astype(np.uint8)
T3=np.clip(cell(cut(can)).mean((1,3)),0,25); tree=np.round(T3*10).astype(np.uint8)
land=(cell(lw).mean((1,3))>.5)
# outlines, most visible first so light devices can draw fewer
sel=np.flatnonzero(ok); cxy=np.column_stack(((b[sel,0]+b[sel,2])/2,(b[sel,1]+b[sel,3])/2)); rank=bh[sel]*np.sqrt(ar[sel])/(1500+np.hypot(*cxy.T)); sel=sel[np.argsort(-rank)]
nv,hh,gg,pts=[],[],[],[]
for q in sel:
    for p in shapely.get_parts(ge[q]):
        if p.geom_type!='Polygon' or p.area<40: continue
        s=shapely.simplify(p.exterior,1.6 if bh[q]<20 else 1.0); c=shapely.get_coordinates(s)[:-1]
        if len(c)<3: continue
        if not shapely.is_ccw(shapely.linearrings(np.vstack((c,c[:1])))): c=c[::-1]
        if len(c)>60: c=c[::int(np.ceil(len(c)/60))]
        ci,cj=int((Y1-c[:,1].mean())/R),int((c[:,0].mean()-X0)/R); base=float(Gc[ci,cj]); nv.append(len(c)); hh.append(min(bh[q],330)*10); gg.append(np.clip(base,0,200)*10); pts.append(np.round(c*4))
P=np.vstack(pts).astype(np.int16); D=P.copy(); D[1:]-=P[:-1]
z=lambda a:base64.b64encode(gzip.compress(a.tobytes(),9)).decode()
meta=dict(nx=nx2,ny=ny2,cell=R*k,x0=X0,y1=Y1,w=W_*R,h=H_*R,n=len(nv),pts=len(P),credit="Contains data derived from Overture Maps Foundation, (c) OpenStreetMap contributors and Microsoft, available under the Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/ . Ground heights (c) Commonwealth of Australia (Geoscience Australia) and tree heights (c) Meta and World Resources Institute, source imagery (c) 2016 Maxar, both CC BY 4.0, resampled: https://creativecommons.org/licenses/by/4.0/")
json.dump(dict(meta=meta,about="Made by scripts/export_city.py. gzip+base64. terrain: height x2, trees x10, land (uint8 grids). count: corners per building (uint8). high, ground: decimetres (uint16). px, py: corner x and y in quarter metres, each the difference from the one before (int16).",terrain=z(np.concatenate([terr.ravel(),tree.ravel(),land.ravel().astype(np.uint8)])),count=z(np.array(nv,np.uint8)),high=z(np.array(hh).astype(np.uint16)),ground=z(np.array(gg).astype(np.uint16)),px=z(D[:,0]),py=z(D[:,1])),open('site/city.json','w'),indent=0)
print({a:b for a,b in meta.items() if a!='credit'},os.path.getsize('site/city.json')//1024,'KB')
