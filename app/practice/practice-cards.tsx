'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { PointerEvent } from 'react';
import styles from './practice-cards.module.css';

const exercises = [
  {
    href: '/immersive-listening',
    name: '沉浸听力',
    description: '从原声里听清连读和词界。',
    tone: 'sand',
  },
  {
    href: '/shadowing',
    name: '影子跟读',
    description: '选一种口音，跟着原声练五句。',
    tone: 'sage',
  },
];

function followPointer(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType === 'touch') return;

  const card = event.currentTarget;
  const bounds = card.getBoundingClientRect();
  card.style.setProperty('--pointer-x', `${event.clientX - bounds.left}px`);
  card.style.setProperty('--pointer-y', `${event.clientY - bounds.top}px`);
  card.dataset.pointing = 'true';
}

function clearPointer(event: PointerEvent<HTMLAnchorElement>) {
  delete event.currentTarget.dataset.pointing;
}

export default function PracticeCards() {
  return (
    <nav aria-label="练习类型" className={styles.cards}>
      {exercises.map(({ href, name, description, tone }) => (
        <Link
          key={href}
          href={href}
          data-tone={tone}
          className={styles.card}
          onPointerEnter={followPointer}
          onPointerMove={followPointer}
          onPointerLeave={clearPointer}
        >
          <div className={styles.copy}>
            <h2>{name}</h2>
            <p>{description}</p>
          </div>
          <ArrowRight aria-hidden="true" className={styles.arrow} strokeWidth={1.5} />
        </Link>
      ))}
    </nav>
  );
}
