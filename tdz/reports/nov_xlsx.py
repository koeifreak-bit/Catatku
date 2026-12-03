import json,os,sys,collections
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import BarChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.formatting.rule import DataBarRule
from openpyxl.worksheet.page import PageMargins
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

FONT="Arial"; NAVY="1B2A41"; ACCENT="2A78D6"; INK="1D2433"; MUTED="6B7280"; LINE="E3E6EC"; BAND="F6F8FB"
GOLD,SILVER,BRONZE="F6D365","D9DDE3","E8B98A"
f=lambda **k: Font(name=FONT,color=k.pop('color',INK),**k)
fill=lambda c: PatternFill("solid",fgColor=c)
bottom=Border(bottom=Side(style="thin",color=LINE))
topb=Border(top=Side(style="medium",color=NAVY))
C=Alignment(horizontal="center",vertical="center"); Lft=Alignment(horizontal="left",vertical="center",indent=1)

def sheet(ws,title,subtitle,rows,rank_col,bar_col,chart_title,chart_col,chart_fmt):
    ws.sheet_view.showGridLines=False
    widths={"A":2,"B":8,"C":12,"D":28,"E":16,"F":14,"G":13,"H":3}
    for k,v in widths.items(): ws.column_dimensions[k].width=v
    # title band
    for c in range(1,9): ws.cell(1,c).fill=fill(NAVY); ws.cell(2,c).fill=fill(NAVY)
    ws.row_dimensions[1].height=34; ws.row_dimensions[2].height=20
    ws["B1"]=title; ws["B1"].font=f(size=18,bold=True,color="FFFFFF"); ws["B1"].alignment=Alignment(vertical="center")
    ws["B2"]=subtitle; ws["B2"].font=f(size=10,color="C9D3E3"); ws["B2"].alignment=Alignment(vertical="top")
    first=9; last=first+len(rows)-1; tot=last+1
    # KPI tiles (rows 4-6)
    tiles=[("B","D","Pilots",f"=COUNTA(C{first}:C{last})","0"),
           ("E","E","Landings",f"=F{tot}","#,##0"),
           ("F","F","In +100 zone",f"=E{tot}","#,##0"),
           ("G","G","Hit rate",f"=G{tot}","0.0%")]
    for a,b,label,frm,fmt in tiles:
        ws.merge_cells(f"{a}4:{b}4"); ws.merge_cells(f"{a}5:{b}5")
        ws[f"{a}4"]=label; ws[f"{a}4"].font=f(size=9,color=MUTED,bold=True); ws[f"{a}4"].alignment=C
        ws[f"{a}5"]=frm; ws[f"{a}5"].font=f(size=18,bold=True,color=ACCENT); ws[f"{a}5"].alignment=C; ws[f"{a}5"].number_format=fmt
        for col in range(ord(a)-64,ord(b)-63):
            for r in (4,5): ws.cell(r,col).fill=fill(BAND)
        ws.cell(5,ord(a)-64).border=Border(bottom=Side(style="medium",color=ACCENT))
    ws.row_dimensions[4].height=18; ws.row_dimensions[5].height=30
    # header row 8
    hdr=["#","Pilot ID","Pilot name","+100 landings","Total landings","Hit rate"]
    for i,h in enumerate(hdr,2):
        c=ws.cell(8,i,h); c.font=f(bold=True,color="FFFFFF",size=10); c.fill=fill(NAVY); c.alignment=C if i!=4 else Lft
    ws.row_dimensions[8].height=26
    for r,(u,nm,z,n) in enumerate(rows,first):
        band=fill(BAND) if (r-first)%2 else fill("FFFFFF")
        ws.cell(r,2,f"=COUNTIF(${rank_col}${first}:${rank_col}${last},\">\"&{rank_col}{r})+1")
        ws.cell(r,3,u); ws.cell(r,4,nm); ws.cell(r,5,z); ws.cell(r,6,n)
        ws.cell(r,7,f"=IF(F{r}=0,0,E{r}/F{r})").number_format="0.0%"
        for c in range(2,8):
            cell=ws.cell(r,c); cell.fill=band; cell.border=bottom; cell.font=f(size=10)
            cell.alignment=Lft if c==4 else C
        ws.cell(r,4).font=f(size=10,bold=True)
        ws.row_dimensions[r].height=19
    # podium
    for r,col in zip(range(first,first+3),(GOLD,SILVER,BRONZE)):
        ws.cell(r,2).fill=fill(col); ws.cell(r,2).font=f(size=10,bold=True)
    # totals
    ws.cell(tot,4,"Total").font=f(bold=True); ws.cell(tot,4).alignment=Lft
    ws.cell(tot,5,f"=SUM(E{first}:E{last})"); ws.cell(tot,6,f"=SUM(F{first}:F{last})")
    ws.cell(tot,7,f"=IF(F{tot}=0,0,E{tot}/F{tot})").number_format="0.0%"
    for c in range(2,8):
        ws.cell(tot,c).border=topb; ws.cell(tot,c).fill=fill("EEF3FA")
        if c>4: ws.cell(tot,c).font=f(bold=True); ws.cell(tot,c).alignment=C
    ws.row_dimensions[tot].height=22
    # in-cell bars
    ws.conditional_formatting.add(f"{bar_col}{first}:{bar_col}{last}",DataBarRule(start_type="num",start_value=0,end_type="max",color="8DB8EE",showValue=True))
    ws.freeze_panes=f"A{first}"; ws.auto_filter.ref=f"B8:G{last}"
    # chart (top 10)
    ch=BarChart(); ch.type="bar"; ch.style=2; ch.title=chart_title
    ch.add_data(Reference(ws,min_col=ord(chart_col)-64,min_row=8,max_row=first+9),titles_from_data=True)
    ch.set_categories(Reference(ws,min_col=4,min_row=first,max_row=first+9))
    s=ch.series[0]; s.graphicalProperties.solidFill=ACCENT; s.graphicalProperties.line.noFill=True
    ch.legend=None; ch.x_axis.scaling.orientation="maxMin"; ch.y_axis.scaling.min=0
    if chart_fmt=="0%": ch.y_axis.scaling.max=1
    ch.y_axis.numFmt=chart_fmt; ch.y_axis.majorGridlines=None; ch.gapWidth=60
    ch.dataLabels=DataLabelList(); ch.dataLabels.showVal=True; ch.dataLabels.numFmt=chart_fmt if chart_fmt!="0%" else "0%"
    ch.dataLabels.showSerName=False; ch.dataLabels.showCatName=False; ch.dataLabels.showLegendKey=False
    ch.roundedCorners=False; ch.title.overlay=False; ch.x_axis.delete=False; ch.y_axis.delete=False
    ch.width=17; ch.height=10.5; ws.add_chart(ch,"I4")
    ws.page_setup.orientation="landscape"; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0
    ws.sheet_properties.pageSetUpPr.fitToPage=True; ws.print_title_rows="8:8"; ws.page_margins=PageMargins(left=0.4,right=0.4,top=0.5,bottom=0.5)

wb=Workbook()
r1=sorted([p for p in pil if p[3]>=5],key=lambda p:(-p[2]/p[3],-p[2],-p[3]))
ws=wb.active; ws.title="By hit rate"
sheet(ws,"November 2026 · +100 touchdown-zone hit rate","Pilots with at least 5 November landings · +100 zone = touchdown 280–460 m from runway start",r1,"G","G","Top 10 by hit rate","G","0%")
r2=sorted(pil,key=lambda p:(-p[2],-p[2]/max(p[3],1)))
ws2=wb.create_sheet("By count")
sheet(ws2,"November 2026 · most landings in the +100 zone","All pilots who flew in November · ranked by number of +100 landings",r2,"E","E","Top 10 by +100 landings","E","0")

n=wb.create_sheet("Notes"); n.sheet_view.showGridLines=False
n.column_dimensions["A"].width=2; n.column_dimensions["B"].width=110
for c in (1,2): n.cell(1,c).fill=fill(NAVY)
n.row_dimensions[1].height=34; n["B1"]="About this report"; n["B1"].font=f(size=18,bold=True,color="FFFFFF"); n["B1"].alignment=Alignment(vertical="center")
items=[("Period","1–30 November 2026"),
("Source","vAMSYS Operations API (PIREP list + touchdown data), pulled 3 Dec 2026"),
("Included",f"{len(nov)} November PIREPs (rejected PIREPs and claims excluded); {sum(p[3] for p in pil)} with touchdown data, flown by {len(pil)} pilots"),
("+100 zone","Final touchdown 280–460 m from the runway start (vAMSYS distance_from_start_ft) — the current IJV TDZ rule"),
("Note","Every November landing is measured against today's zone. The scoring bot went live on 8 Nov and the zone was adjusted on 9 Nov, so a few early-November landings counted here did not actually receive +100 in vAMSYS."),
("Hit rate","+100 landings ÷ total landings (formula). The 'By hit rate' tab lists only pilots with at least 5 landings, because small samples swing percentages a lot."),
("Ranks","Pilots with exactly the same value share a rank. Gold / silver / bronze mark the top 3.")]
r=3
for k,v in items:
    n.cell(r,2,k).font=f(size=9,bold=True,color=MUTED); r+=1
    c=n.cell(r,2,v); c.font=f(size=11); c.alignment=Alignment(wrap_text=True,vertical="top"); n.row_dimensions[r].height=32 if len(v)>110 else 18; r+=2
wb.save(out); print(out)
