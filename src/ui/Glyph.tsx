import {GLYPHS,type GlyphName} from './glyphs';

export type {GlyphName};
/** Every icon of the site. Its name is for the eyes only: the button itself says what it does. */
export const Glyph=({name,size=18}:{name:GlyphName;size?:number})=><svg className="glyph" aria-hidden="true" width={size} height={size} viewBox="0 0 256 256" fill="currentColor"><path d={GLYPHS[name]}/></svg>;
