import { DOC_GUIDES_PART1 } from './docsPart1';
import { DOC_GUIDES_PART2 } from './docsPart2';

export type { DocBlock, DocGuide, DocSection } from './docsTypes';

export const DOC_GUIDES = [...DOC_GUIDES_PART1, ...DOC_GUIDES_PART2];
