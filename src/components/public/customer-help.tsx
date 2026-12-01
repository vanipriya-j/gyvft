"use client";
import { useState } from "react";
import { Search, ArrowUpRight, BookOpen, Mail } from "lucide-react";
import Link from "@/components/ui/navigation-link";
import { customerHelp } from "@/content/customer-help";
import styles from "./customer-help.module.css";
export function CustomerHelp() {
  const [query, setQuery] = useState(""),
    [expanded, setExpanded] = useState(false);
  const term = query.trim().toLocaleLowerCase(),
    topics = customerHelp
      .map((topic) => ({
        ...topic,
        questions: topic.questions.filter(
          (q) =>
            !term ||
            [
              topic.title,
              q.question,
              ...q.answer,
              ...(q.steps || []),
              q.keywords || "",
            ]
              .join(" ")
              .toLocaleLowerCase()
              .includes(term),
        ),
      }))
      .filter((topic) => topic.questions.length),
    count = topics.reduce((n, t) => n + t.questions.length, 0);
  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <p className={styles.eyebrow}>
          <BookOpen size={15} aria-hidden="true" />
          Customer guide
        </p>
        <h1>Help with your GYVFT.</h1>
        <p>From your first sign-in to your next thoughtful gift.</p>
        <div className={styles.actions}>
          <Link href="/account">
            My GYVFT <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <Link href="/account/login?mode=signup">Create account</Link>
        </div>
      </div>
      <div className={styles.toolbar}>
        <label>
          <span className="sr-only">Search the help guide</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search: password, occasions, points…"
          />
        </label>
        <button onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Collapse answers" : "Expand answers"}
        </button>
      </div>
      {!term && (
        <>
          <section className={styles.start} aria-label="Quick start">
            <h2>New here? Start with three small things.</h2>
            <ol>
              <li>
                <a href="#account">
                  <span>1</span>Set up your account
                </a>
              </li>
              <li>
                <a href="#people">
                  <span>2</span>Add your people and dates
                </a>
              </li>
              <li>
                <a href="#gift-requests">
                  <span>3</span>Plan a gift when you’re ready
                </a>
              </li>
            </ol>
          </section>
        </>
      )}
      {term && (
        <p role="status" className={styles.result}>
          {count} {count === 1 ? "answer" : "answers"} found{" "}
          <button onClick={() => setQuery("")}>Clear search</button>
        </p>
      )}
      <div className={styles.layout}>
        <nav className={styles.contents} aria-label="Help topics">
          <p>In this guide</p>
          {topics.map((topic) => (
            <a href={`#${topic.id}`} key={topic.id}>
              {topic.title}
            </a>
          ))}
        </nav>
        <div className={styles.topics}>
          {!topics.length && (
            <div className={styles.empty}>
              <h2>No matching answers yet.</h2>
              <p>Try a shorter search or ask the GYVFT team.</p>
              <button onClick={() => setQuery("")}>Show the full guide</button>
            </div>
          )}
          {topics.map((topic) => (
            <section key={topic.id} id={topic.id} className={styles.topic}>
              <h2>{topic.title}</h2>
              <p>{topic.intro}</p>
              <div className={styles.questions}>
                {topic.questions.map((question) => (
                  <details
                    key={question.id}
                    id={question.id}
                    open={expanded || !!term || undefined}
                  >
                    <summary>
                      {question.question}
                      <span aria-hidden="true">+</span>
                    </summary>
                    <div className={styles.answer}>
                      {question.answer.map((paragraph, i) => (
                        <p key={i}>{paragraph}</p>
                      ))}
                      {question.steps && (
                        <ol>
                          {question.steps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      )}
                      {question.links && (
                        <div className={styles.answerLinks}>
                          {question.links.map((link) => (
                            <Link key={link.href} href={link.href}>
                              {link.label}
                              <ArrowUpRight size={14} aria-hidden="true" />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      <section className={styles.contact} aria-label="Contact support">
        <div>
          <Mail size={23} aria-hidden="true" />
          <h2>Still need a hand?</h2>
          <p>
            For an existing gift, message the team from My gifts. For account or
            rewards help, include your account email and order reference.
          </p>
        </div>
        <div className={styles.actions}>
          <Link href="/account/gifts">My gifts</Link>
          <Link href="mailto:hello@gyvft.com">Email GYVFT</Link>
        </div>
      </section>
    </div>
  );
}
