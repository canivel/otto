/**
 * Blocking Questions Alert
 * Shows a prominent banner when there are pending blocking questions
 * that prevent agent execution from continuing
 */

import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, MessageCircleQuestion, Send, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { getProjectQuestions, answerQuestion, type PmQuestion } from '@/lib/api';

interface BlockingQuestionsAlertProps {
  projectId: string;
  className?: string;
}

export function BlockingQuestionsAlert({ projectId, className }: BlockingQuestionsAlertProps) {
  const [questions, setQuestions] = useState<PmQuestion[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Fetch questions
  const fetchQuestions = useCallback(async () => {
    try {
      const allQuestions = await getProjectQuestions(projectId);
      // Filter to only blocking pending questions
      const blocking = allQuestions.filter(q => q.isBlocking && q.status === 'pending');
      setQuestions(blocking);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch questions:', err);
      setError('Failed to load questions');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchQuestions();
    // Poll every 10 seconds for new questions
    const interval = setInterval(fetchQuestions, 10000);
    return () => clearInterval(interval);
  }, [fetchQuestions]);

  // Handle answer submission
  const handleSubmit = async (questionId: string) => {
    const answer = answers[questionId];
    if (!answer?.trim()) return;

    setSubmitting(questionId);
    try {
      await answerQuestion(projectId, questionId, answer);
      // Remove answered question from list
      setQuestions(prev => prev.filter(q => q.id !== questionId));
      setAnswers(prev => {
        const newAnswers = { ...prev };
        delete newAnswers[questionId];
        return newAnswers;
      });
    } catch (err) {
      console.error('Failed to submit answer:', err);
      setError('Failed to submit answer');
    } finally {
      setSubmitting(null);
    }
  };

  // Don't render if no blocking questions
  if (loading || questions.length === 0) {
    return null;
  }

  return (
    <Card className={cn(
      'border-2 border-orange-500/50 bg-orange-500/5 overflow-hidden',
      className
    )}>
      {/* Header - always visible */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-4 hover:bg-orange-500/10 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-orange-500/20">
            <AlertTriangle className="h-5 w-5 text-orange-500" />
          </div>
          <div className="text-left">
            <h3 className="font-semibold text-orange-600 dark:text-orange-400">
              Action Required
            </h3>
            <p className="text-sm text-muted-foreground">
              {questions.length} blocking question{questions.length !== 1 ? 's' : ''} need your input to continue
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-orange-500/20 text-orange-600 dark:text-orange-400 text-sm font-medium">
            {questions.length} pending
          </span>
          {expanded ? (
            <ChevronUp className="h-5 w-5 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
      </button>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-orange-500/30 p-4 space-y-4">
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          {questions.map((question) => (
            <div
              key={question.id}
              className="p-4 rounded-lg bg-background border space-y-3"
            >
              <div className="flex items-start gap-3">
                <MessageCircleQuestion className="h-5 w-5 text-orange-500 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium">{question.question}</p>
                  {question.context && (
                    <p className="text-sm text-muted-foreground mt-1">
                      {question.context}
                    </p>
                  )}
                  {question.secretKey && (
                    <p className="text-xs text-muted-foreground mt-1 font-mono">
                      Will be saved as: {question.secretKey}
                    </p>
                  )}
                </div>
                <span className={cn(
                  'px-2 py-0.5 rounded text-xs font-medium flex-shrink-0',
                  question.questionType === 'secret' && 'bg-purple-500/10 text-purple-600',
                  question.questionType === 'config' && 'bg-blue-500/10 text-blue-600',
                  question.questionType === 'clarification' && 'bg-gray-500/10 text-gray-600',
                )}>
                  {question.questionType}
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmit(question.id);
                }}
                className="flex gap-2"
              >
                <Input
                  type={question.questionType === 'secret' ? 'password' : 'text'}
                  placeholder={question.questionType === 'secret' ? 'Enter secret value...' : 'Enter your answer...'}
                  value={answers[question.id] || ''}
                  onChange={(e) => setAnswers(prev => ({ ...prev, [question.id]: e.target.value }))}
                  disabled={submitting === question.id}
                  className="flex-1"
                />
                <Button
                  type="submit"
                  disabled={!answers[question.id]?.trim() || submitting === question.id}
                  size="sm"
                >
                  {submitting === question.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-1" />
                      Submit
                    </>
                  )}
                </Button>
              </form>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
