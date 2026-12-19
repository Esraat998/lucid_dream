// Role-named colours for the night. Each night starts at dusk (the mockup's boardwalk, colour for
// colour) and slides into the late, moonlit palette from round 2 as it goes on. Painters mix the
// two by the night's progress, so only #rrggbb values live here.

export interface NightPalette
{
    sea : [string, string, string];
    sand : [string, string];
    road : [string, string];
    rumble : string;           // the coloured rumble strip blocks (the others are pale)
    rumblePale : string;
    dash : string;
    dashGlow : string;
    palm : string;
    lampPost : string;
    glint : [number, number, number];
}

export const DUSK : NightPalette = {
    sea : ["#b0457e", "#4e1a63", "#160828"],
    sand : ["#5a2560", "#24102e"],
    road : ["#26163a", "#2a1940"],
    rumble : "#ff7fb6",
    rumblePale : "#f4e8ff",
    dash : "#fff4fb",
    dashGlow : "#ff86c8",
    palm : "#12061f",
    lampPost : "#1a0a28",
    glint : [255, 200, 140],
};

export const LATE : NightPalette = {
    sea : ["#5a3a8a", "#251a5a", "#0a0820"],
    sand : ["#2a2160", "#0e0b26"],
    road : ["#26163a", "#2a1940"],
    rumble : "#7fa8ff",
    rumblePale : "#f4e8ff",
    dash : "#fff4fb",
    dashGlow : "#86a8ff",
    palm : "#0a0820",
    lampPost : "#1a0a28",
    glint : [220, 215, 255],
};

// Traffic paint at night: body and shadow.
export const NIGHT_TRAFFIC : [string, string][] = [["#2fc6c9", "#0d3c4f"], ["#f2e3c6", "#6b4a52"], ["#3f5bd9", "#141c4d"], ["#ffb95c", "#6b2f2a"]];
export const PLAYER : [string, string] = ["#ff4f7e", "#4a0f2e"];
