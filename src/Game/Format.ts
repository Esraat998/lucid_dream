// Units and number formatting shared by the sim, the HUD and the save.

// One world unit is two metres: 22 units a second shows as 88 mph.
export const UNIT_M = 2;
export const KM = 1000 / UNIT_M;

export function FormatKm(units : number) : string
{
    return (units / KM).toFixed(1);
}

export function FormatScore(n : number) : string
{
    const s = Math.floor(n).toString();
    let out = "";
    for(let i = 0; i < s.length; i++)
    {
        if(i > 0 && (s.length - i) % 3 === 0) out += ",";
        out += s[i];
    }
    return out;
}
