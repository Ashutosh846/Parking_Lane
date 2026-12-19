import { findDistrictForPoint, getTalukasForDistrict } from './vidarbha.js';

const text = (v,max) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const normalize = s=>String(s||'').toLowerCase().replace(/\b(tehsil|tahsil|taluka|subdistrict)\b/g,'').replace(/[^\p{L}\p{N}]/gu,'');
export function districtLocation(lat,lng) {
    const d=findDistrictForPoint(lat,lng);
    return d ? { district:d.name, division:d.division } : {};
}
export function normalizeReverse(lat,lng,result) {
    const local=districtLocation(lat,lng);
    const a=result?.address || {};
    if (!result?.display_name || (a.country_code && a.country_code.toLowerCase() !== 'in')) return local;
    // A reverse response describes the nearest mapped object; authoritative district comes from the boundary dataset.
    const talukas=getTalukasForDistrict(local.district);
    const candidates=[a.city_district,a.county,a.municipality,a.state_district,a.city,a.town,a.village].map(normalize).filter(Boolean);
    const match=candidates.map(c=>talukas.find(t=>[t.name,t.marathiName,...(t.aliases||[])].map(normalize).includes(c))).find(Boolean) || (local.district==='Nagpur' && normalize(a.city)==='nagpur' ? talukas.find(t=>t.name==='Nagpur Urban') : undefined);
    return {
        ...local,
        ...(match ? {taluka:match.name}:{}),
        city:text(a.city||a.town||a.village||a.municipality,120),
        locality:text(a.suburb||a.neighbourhood||a.quarter||a.hamlet||a.city_district,120),
        lane:text(a.road||a.pedestrian||a.residential||a.path,150),
        ward:text(a.ward || (/^ward\b/i.test(a.city_district||'') ? a.city_district : ''),80),
        address:text(result.display_name,1000)
    };
}
