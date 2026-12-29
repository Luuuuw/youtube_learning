import { batchLessons } from './batch-lessons';
import { episode, type ListeningEpisode } from './episode';

export type Judgment = 'already' | 'after';
type Choices = Record<Judgment, string>;

export type ListeningLesson = {
  slug: string;
  episode: ListeningEpisode;
  description: string;
  openingScene: string;
  openingQuestion: string;
  openingChoices: Choices;
  clueWord: string;
  clueCorrection: string;
  clueQuote: string;
  clueEvidence: string;
  revealTitle: string;
  revealQuote: string;
  revealEvidence: string;
  transferScene: string;
  transferQuestion: string;
  transferChoices: Choices;
  transferCorrection: string;
  transferEvidence: string;
};

export const lessons: ListeningLesson[] = [
  {
    slug: 'first-red-flag',
    episode,
    description: '路上一个人都没有。她是什么时候察觉不对劲的？',
    openingScene: '走上步道',
    openingQuestion: '她当时就察觉不对劲了吗？',
    openingChoices: { already: '她当时就发现了', after: '她后来才意识到' },
    clueWord: 'have',
    clueCorrection: '再听听 should have 落在什么地方。',
    clueQuote: 'I should have caught on to',
    clueEvidence: '她回头才明白，路上没人就是自己当时没留意的信号。',
    revealTitle: '为什么小路上一个人都没有？',
    revealQuote: 'the alternate route',
    revealEvidence: '她原以为是天气或时间的缘故。听到这几个词才知道，她从另一端走上了更难的路线。',
    transferScene: '纽约 · 厨房',
    transferQuestion: '她已经换了面，还是尝过后才觉得该换？',
    transferChoices: { already: '她已经换了', after: '她后来才觉得该换' },
    transferCorrection: '注意她是在评价刚才做过的选择。',
    transferEvidence: '她尝过之后觉得当初应该用另一种面。',
  },
  ...batchLessons,
];
