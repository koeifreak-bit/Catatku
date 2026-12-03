import json,os,sys,collections
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import BarChart, Reference
from openpyxl.utils import get_column_letter
sp=sys.argv[1]; out=sys.argv[2]; FT=0.3048
L=json.load(open(f"{sp}/stats/list.json")); P={int(k):v for k,v in json.load(open(f"{sp}/stats/pilots.json")).items()}
nov=[p for p in L if p['created_at'][:7]=='2026-11' and p['status'] not in ('rejected','invalidated') and p.get('type')!='claim']
def td(pid):
    f=f"{sp}/stats/d/{pid}.json"
    t=(json.load(open(f))['pd'].get('touchdowns') or []) if os.path.exists(f) else (json.load(open(f"{sp}/stats/td/{pid}.json")) or [])
    t=[x for x in t if x.get('distance_from_start_ft') not in (None,'')]
    return float(t[-1]['distance_from_start_ft'])*FT if t else None
agg=collections.defaultdict(lambda: [0,0])
for p in nov:
    m=td(p['id'])
    if m is None: continue
    agg[p['pilot_id']][1]+=1; agg[p['pilot_id']][0]+=280<=m<460
pil=[(P.get(pid,{}).get('username',''),(P.get(pid,{}).get('name') or '').strip(),z,n) for pid,(z,n) in agg.items()]

F="Arial"; H=Font(name=F,bold=True,color="FFFFFF"); HF=PatternFill("solid",fgColor="1F4E78")
B=Font(name=F); BB=Font(name=F,bold=True); IN=Font(name=F,color="0000FF")
thin=Side(style="thin",color="BFBFBF"); BOX=Border(top=thin,bottom=thin,left=thin,right=thin)
TOT=PatternFill("solid",fgColor="DDEBF7")
wb=Workbook()

def table(ws,title,sub,rows,rank_by_rate):
    ws["A1"]=title; ws["A1"].font=Font(name=F,bold=True,size=14)
    ws["A2"]=sub; ws["A2"].font=Font(name=F,italic=True,color="595959")
    hdr=["Rank","Pilot ID","Pilot Name","Landings in +100 zone (280-460 m)","Total landings","Hit rate"]
    for i,h in enumerate(hdr,1):
        c=ws.cell(4,i,h); c.font=H; c.fill=HF; c.alignment=Alignment(horizontal="center",vertical="center",wrap_text=True); c.border=BOX
    first=5; last=first+len(rows)-1
    for r,(u,nm,z,n) in enumerate(rows,first):
        ws.cell(r,2,u); ws.cell(r,3,nm)
        ws.cell(r,4,z).font=IN; ws.cell(r,5,n).font=IN
        ws.cell(r,6,f"=IF(E{r}=0,0,D{r}/E{r})").number_format="0.0%"
        col="F" if rank_by_rate else "D"
        ws.cell(r,1,f"=RANK({col}{r},${col}${first}:${col}${last})")
        for c in range(1,7):
            ws.cell(r,c).border=BOX
            if c not in (4,5): ws.cell(r,c).font=B
    t=last+1
    ws.cell(t,3,"Total").font=BB
    ws.cell(t,4,f"=SUM(D{first}:D{last})").font=BB; ws.cell(t,5,f"=SUM(E{first}:E{last})").font=BB
    c=ws.cell(t,6,f"=IF(E{t}=0,0,D{t}/E{t})"); c.font=BB; c.number_format="0.0%"
    for c in range(1,7): ws.cell(t,c).fill=TOT; ws.cell(t,c).border=BOX
    for col,wd in zip("ABCDEF",(7,11,28,18,12,10)): ws.column_dimensions[col].width=wd
    ws.row_dimensions[4].height=32; ws.freeze_panes="A5"; ws.auto_filter.ref=f"A4:F{last}"
    return first,last

# 1) ranking by hit rate, min 5
r1=sorted([p for p in pil if p[3]>=5],key=lambda p:(-p[2]/p[3],-p[2],-p[3]))
ws=wb.active; ws.title="By hit rate (min 5)"
f1,l1=table(ws,"IJV November 2026: +100 touchdown-zone hit rate by pilot",
            "Pilots with at least 5 November landings, sorted by hit rate (ties: more +100 landings first). Blue = data from vAMSYS; black = formulas.",r1,True)
ch=BarChart(); ch.type="bar"; ch.style=10; ch.title="Top 10 by hit rate"; ch.y_axis.title="Hit rate"; ch.y_axis.numFmt="0%"
ch.add_data(Reference(ws,min_col=6,min_row=4,max_row=f1+9),titles_from_data=True); ch.set_categories(Reference(ws,min_col=3,min_row=f1,max_row=f1+9))
ch.legend=None; ch.x_axis.scaling.orientation="maxMin"; ch.y_axis.scaling.min=0; ch.y_axis.scaling.max=1
ch.roundedCorners=False; ch.title.overlay=False; ch.y_axis.title.overlay=False; ch.x_axis.delete=False; ch.y_axis.delete=False
ch.width=18; ch.height=10; ws.add_chart(ch,"H4")

# 2) by count
r2=sorted(pil,key=lambda p:(-p[2],-p[2]/max(p[3],1)))
ws2=wb.create_sheet("By count")
table(ws2,"IJV November 2026: most landings in the +100 zone","All 78 pilots who flew in November, sorted by number of +100 landings.",r2,False)

# 3) notes
n=wb.create_sheet("Notes")
notes=[("About this workbook",True),
("Period: 1-30 November 2026. Source: vAMSYS Operations API (PIREP list + touchdown data), pulled 3 Dec 2026.",False),
(f"Included: {len(nov)} November PIREPs (rejected PIREPs and claims excluded); {sum(p[3] for p in pil)} with touchdown data, flown by {len(pil)} pilots.",False),
("+100 zone: final touchdown 280-460 m from the runway start (vAMSYS distance_from_start_ft), the current IJV TDZ rule.",False),
("Every November landing is measured against today's zone. The scoring bot went live on 8 Nov and the zone was adjusted on 9 Nov, so a few early-November landings counted here did not actually receive +100 in vAMSYS.",False),
("Hit rate = landings in the +100 zone / total landings with touchdown data (column F is a formula).",False),
("'By hit rate' lists only pilots with at least 5 landings, since small samples swing percentages a lot (e.g. 1 of 1 = 100%).",False)]
for i,(t,b) in enumerate(notes,1):
    c=n.cell(i,1,t); c.font=Font(name=F,bold=b,size=13 if i==1 else 11); c.alignment=Alignment(wrap_text=True,vertical="top")
n.column_dimensions["A"].width=110
wb.save(out); print(out,len(r1),len(r2))
