"""Exercise the actual tab detector against synthetic translated warehouse headers."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "deployments" / "36c"

def serve(route):
    name = route.request.url.split("/")[-1]
    if not name:
        return route.fulfill(content_type="text/html", body="<main></main>")
    if name not in ("warehouse-grid.mjs", "duel-calculator-ocr.mjs", "duel-calculator-rules.mjs"):
        return route.abort()
    route.fulfill(content_type="text/javascript", body=(root / name).read_bytes())

test = """async () => {
 const {selectedWarehouseTab,parseTileCount} = await import('/warehouse-grid.mjs');
 const labels = [
 'Warehouse|Items|Hero|Equipment|Resources|Speed Up',
 'Lagerhaus|Gegenstand|Held|Rüstung|Ressourcen|Beschl.',
 'Entrepôt|Objets|Héros|Équipement|Ressources|Accélération',
 'Almacén|Objetos|Héroe|Equipo|Recursos|Acelerar',
 'Armazém|Itens|Herói|Equipamento|Recursos|Acelerar',
 'Склад|Предметы|Герой|Снаряжение|Ресурсы|Ускорения',
 'المستودع|الأغراض|الأبطال|المعدات|الموارد|تسريع',
 '倉庫|アイテム|英雄|装備|資源|加速',
 '仓库|物品|英雄|装备|资源|加速',
 '창고|아이템|영웅|장비|자원|가속',
 'Depo|Eşyalar|Kahraman|Ekipman|Kaynaklar|Hızlandır',
 'คลังสินค้า|ไอเทม|ฮีโร่|อุปกรณ์|ทรัพยากร|เร่งความเร็ว'
 ];
 const keys=['items','hero','equipment','resources','speedup'];
 let checks=0;
 for (const line of labels) for(const w of [591,900,1080]) for(let active=0;active<5;active++) {
   const [title,...tabs]=line.split('|');
   const canvas=document.createElement('canvas');
   canvas.width=w; canvas.height=Math.ceil(w*.36);
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   ctx.scale(w/1000,w/1000);
   ctx.fillStyle='#241c17';ctx.fillRect(0,0,1000,360);
   ctx.textAlign='center';ctx.fillStyle='#fceade';ctx.font='bold 45px Arial';
   ctx.fillText(title,500,150);
   ctx.fillStyle='#dcd7d1';ctx.fillRect(0,295,1000,65);
   for(let i=0;i<5;i++){
     const top=i===active ? 208 : 225;
     ctx.fillStyle=i===active?'#dcd7d1':'#baaf9d';
     ctx.fillRect(10+196*i,top,192,300-top);
     ctx.fillStyle='#38271d';ctx.font='bold 30px Arial';
     ctx.fillText(tabs[i],106+i*196,270,181);
   }
   const key=selectedWarehouseTab(canvas,{x:w*.045,size:w*.202,column:0,y:Math.floor(w*.35)},true);
   if(key!==keys[active]) throw Error([title,w,active,key].join(' '));
   checks++;
 }
 for(const [text,count] of [['17,2M',17200000],['17.2M',17200000],['1,234',1234],['4,5K',4500]]){
   if(parseTileCount(text)?.count!==count) throw Error(text);
 }
 return checks;
}"""

with sync_playwright() as p:
    for e in [p.chromium,p.firefox,p.webkit]:
        b=e.launch(channel="msedge" if e==p.chromium else None)
        t=b.new_page()
        t.route("**/*",serve)
        t.goto("http://localhost/")
        print(e.name,t.evaluate(test),flush=True)
        b.close()
