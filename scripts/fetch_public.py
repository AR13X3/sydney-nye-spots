"""Public land, streets/paths and stations from Overture Maps. Usage: fetch_public.py <theme> <type>"""
import sys,requests,duckdb
from concurrent.futures import ThreadPoolExecutor
th,ty=sys.argv[1:]; W,S,E,N=151.10,-33.93,151.30,-33.78
B=f"https://stac.overturemaps.org/2026-12-16.0/{th}/{ty}/"
c=requests.get(B+"collection.json",timeout=30).json()
it=[l['href'] for l in c['links'] if l['rel']=='item']
def f(h): j=requests.get(requests.compat.urljoin(B,h),timeout=30).json(); return j['bbox'],j['assets']
with ThreadPoolExecutor(16) as p: I=list(p.map(f,it))
urls=[]
for b,a in I:
    if b[0]<E and b[2]>W and b[1]<N and b[3]>S:
        v=[x['href'] for x in a.values() if x['href'].startswith('http') and 's3' in x['href']]; urls.append(v[0])
q=duckdb.connect(); q.sql("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2'")
cols={'land_use':"subtype,class",'infrastructure':"subtype,class",'segment':"subtype,class",'water':"subtype,class"}[ty]
q.sql(f"""copy (select id,{cols},names.primary as name,st_aswkb(geometry) as wkb from read_parquet({urls})
 where bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}) to 'data/{ty}.parquet'""")
print(ty,len(urls),q.sql(f"select subtype,class,count(*) n from 'data/{ty}.parquet' group by 1,2 order by 3 desc limit 40").fetchall())
