const nhpc=["NHPC Limited","NSE · NHPC","Direct operator · FY25","https://nsearchives.nseindia.com/corporate/NHPC_08082025133047_Intimation_AR_49AGM_202425.pdf#page=19"];
const hp=["HPSEBL","No verified listing","Historical tariff filing","https://webdocuploader.hpseb.in/uploader/download2.php?link=%2Fportal%2Fcurrenttariffrates%2FTariff+order+Fy+19-20.pdf#page=161"];
export const owners:Record<string,string[]>={
 IND0000074:nhpc,IND0000073:nhpc,IND0000075:nhpc,
 IND0000028:hp,IND0000060:hp,IND0000119:hp,IND0000454:hp,
 IND0000070:["Greenko Budhil Hydro Power","No verified listing","FY24 subsidiary","https://dev-bigr.greenko.com/assets/Investor%20pdf%27s/IR%202023-24.pdf#page=132"],
 IND0000515:["IA Hydro Energy","No verified listing","Shri Bajrang subsidiary","https://sbpil.co.in/our-subsidiaries"],
 WRI1026624:["TERNA Energy → Masdar","Former ticker excluded","2025 acquisition","https://masdar.ae/en/news/newsroom/masdar-cements-major-european-expansion"],
 WRI1075589:["Chongqing Lee & Man Paper","HKEX · 2314","Parent candidate · excluded","https://www.gem.wiki/Chongqing_Lee_%26_Man_Paper_power_station"],
 WRI1070092:["Chongqing Songji Power","No verified listing","Secondary evidence","https://www.gem.wiki/Yongchuan_Songgai_power_station"],
 WRI1070792:["Luzhou Chuannan Power","1071.HK / 1088.HK","Indirect candidates · excluded","https://www.gem.wiki/Luzhou_Chuannan_power_station"]
};

import nuclear from "./nuclear.json";
import india from "./india.json";
for(const site of india)owners[site.id]=nhpc;
for(const u of nuclear.units){
 const id="USA"+u.id.split("-")[0].padStart(7,"0");
 owners[id]=[u.owner,u.ticker,"Operating owner · EIA 2025 snapshot",nuclear.ownership];
}
