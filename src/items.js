// 数据源是随工程归档的用户本地清单，网页构建时内联，不需要请求文件或在线服务。
(() => {
  'use strict';
  const {catalog,names}=globalThis.ForgeSource||{catalog:require('../assets/catalog.json'),names:require('../assets/names.json')};
  const items=Object.create(null),bySlug=Object.create(null),recipes=[],byOutput=Object.create(null),uses=Object.create(null),base=[],outputs=[];
  // 保持历史材料编号稳定。货架首屏由引擎随机生成。
  const firstIds=['boots','gloves','belt_of_strength','blades_of_attack','chainmail'];
  const tints={消耗品:'#ffc578',属性:'#90d48b',攻击:'#cd9679',防护:'#58decd',配件:'#af96fa',Accessories:'#cda861',Armor:'#7dabc1',Support:'#6bc9bf',Magical:'#b49cf6',Weapons:'#ed917b',Armaments:'#a1cf86'};
  // 所有基础物品共用一个货架，只按用途展示，组内按原价排序。
  const sections={
    '属性':'branches circlet crown gauntlets slippers mantle belt_of_strength boots_of_elves robe ogre_axe blade_of_alacrity staff_of_wizardry reaver eagle mystic_staff'.split(' '),
    '攻击':'quelling_blade blight_stone orb_of_frost orb_of_venom blades_of_attack gloves quarterstaff lifesteal broadsword blitz_knuckles claymore mithril_hammer hyperstone demon_edge relic'.split(' '),
    '防护':'ring_of_protection ring_of_regen fluffy_hat shawl chainmail ring_of_health cloak splintmail helm_of_iron_will vitality_booster point_booster talisman_of_evasion platemail ghost ring_of_tarrasque'.split(' '),
    '配件':'blood_grenade boots blink chasm_stone gem magic_stick sobi_mask shadow_amulet voodoo_mask wind_lace wizard_hat diadem ultimate_orb energy_booster void_stone tiara_of_selemene'.split(' '),
    '消耗品':'aghanims_shard bottle clarity dust enchanted_mango faerie_fire flask infused_raindrop ward_observer ward_sentry smoke_of_deceit tango tpscroll'.split(' ')
  };
  const labels=Object.fromEntries(Object.entries(sections).flatMap(([name,list])=>list.map(id=>[id,name])));
  for(const v of catalog.items) {
    const [name,...aliases]=names[v.slug].split('|');
    const id=v.internal.replace(/^item_/,'').toLowerCase(),crafted=v.recipes.length>0;
    if(items[id]||!name)throw Error('命名冲突或缺失 '+id);
    bySlug[v.slug]=id;
    const category=crafted?v.category:labels[id];
    if(!category)throw Error('缺少物品用途分类 '+id);
    const it={id,name,en:v.name,slug:v.slug,category,aliases:[v.slug,...aliases],glyph:name[0],color:tints[category]||'#b7d2e6',price:v.cost,crafted};
    items[id]=it;uses[id]=[];
    (crafted?outputs:base).push(id);
  }
  const sorted=[...firstIds,...base.filter(k=>!firstIds.includes(k))];
  for(const v of catalog.items) for(const list of v.recipes) {
    const id=bySlug[v.slug], inputs=list.map(k=>bySlug[k]);
    const price=inputs.reduce((sum,key)=>sum+items[key].price,v.fee);
    if(price!==v.cost||inputs.length<1||inputs.length>5)throw Error('配方不一致 '+v.slug);
    const recipe={id,key:id+':'+(byOutput[id]?.length||0),inputs,fee:v.fee,price,single:inputs.length===1};
    (byOutput[id] ||= []).push(recipe);
    recipes.push(recipe);
    for(const part of new Set(inputs))uses[part].push(recipe);
  }
  const lookup=Object.fromEntries(recipes.map(r=>[r.key,r]));
  function leaves(r) {return r.inputs.flatMap(id=>items[id].crafted?leaves(byOutput[id][0]):[id])}
  for(const r of recipes)r.leaves=leaves(r);
  const materials=sorted.filter(id=>uses[id].length>0);
  // 没有合成去向的旧物品只供读取旧存档和出售，不可再次购入。
  const groups=Object.fromEntries(Object.entries(sections).map(([name,ids])=>[name,
    ids.filter(id=>materials.includes(id)).sort((a,b)=>items[a].price-items[b].price)
  ]).filter(([,ids])=>ids.length));
  globalThis.ForgeDB={items,base:materials,groups,materials,outputs,recipes,byOutput,uses,lookup,leaves,bySlug};
})();
