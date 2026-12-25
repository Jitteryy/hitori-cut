import {Glyph,type GlyphName} from './ui/Glyph';

const names={star:'lightning-fill',file:'file-video',down:'download-simple',again:'arrows-clockwise',next:'arrow-right',cut:'scissors',play:'play-fill',stop:'stop-fill',copy:'copy',voice:'microphone',music:'music-notes',shots:'crosshair',plus:'plus'} satisfies Record<string,GlyphName>;
export const Icon=({name,size=18}:{name:keyof typeof names;size?:number})=><Glyph name={names[name]} size={size}/>;
