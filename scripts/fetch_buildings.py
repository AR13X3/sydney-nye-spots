"""Building footprints and heights: Overture Maps 2026-12-16 release."""
import requests,duckdb
from concurrent.futures import ThreadPoolExecutor
W,S,E,N=151.10,-33.93,151.30,-33.78
B="https://stac.overturemaps.org/2026-12-16.0/buildings/building/"
c=requests.get(B+"collection.json",timeout=30).json()
it=[l['href'] for l in c['links'] if l['rel']=='item']; print(len(it),'items')
def f(h):
    j=requests.get(requests.compat.urljoin(B,h),timeout=30).json(); return j['bbox'],j['assets']
with ThreadPoolExecutor(16) as p: I=list(p.map(f,it))
hit=[a for b,a in I if b[0]<E and b[2]>W and b[1]<N and b[3]>S]
urls=[]
for a in hit:
    v=[x['href'] for x in a.values() if x['href'].startswith('http') and 's3' in x['href']] or [x['href'] for x in a.values()]
    urls.append(v[0])
print(urls)
q=duckdb.connect(); q.sql("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2'")
q.sql(f"""copy (select id,height,num_floors,subtype,class,names.primary as name,sources[1].dataset as src,st_aswkb(geometry) as wkb
 from read_parquet({urls}) where bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}) to 'data/buildings.parquet'""")
print(q.sql("select count(*),count(height),count(num_floors),avg(height),max(height) from 'data/buildings.parquet'"))
print(q.sql("select src,count(*),count(height) from 'data/buildings.parquet' group by 1"))
