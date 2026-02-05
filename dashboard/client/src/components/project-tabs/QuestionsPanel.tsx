import { useState, useCallback, useEffect } from 'react';
import { MessageCircleQuestion, Send, SkipForward, Loader2, AlertTriangle } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface PmQuestion {
  id: string;
  question: string;
  questionType: 'secret' | 'config' | 'clarification' | 'approval';
  context: string | null;
  secretKey: string | null;
  status: 'pending' | 'answered' | 'skipped' | 'auto_resolved';
  isBlocking: boolean;
  priority: number;
  answer: string | null;
  createdAt: string;
}

interface QuestionsPanelProps {
  projectId: string;
}

export function QuestionsPanel({ projectId }: QuestionsPanelProps) {
  const [questions, setQuestions] = useState<PmQuestion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState<string | null>(null);

  const fetchQuestions = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await fetch(`/api/projects/${projectId}/questions`);
      if (!response.ok) throw new Error('Failed to fetch questions');
      const data = await response.json();
      setQuestions(data.questions);
    } catch (err) {
      console.error('Failed to load questions:', err);
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchQuestions();
  }, [fetchQuestions]);

  const handleAnswer = async (questionId: string) => {
    const answer = answers[questionId];
    if (!answer) return;

    setSubmitting(questionId);
    try {
      const response = await fetch(`/api/projects/${projectId}/questions/${questionId}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      });
      if (!response.ok) throw new Error('Failed to answer question');
      setAnswers((prev) => ({ ...prev, [questionId]: '' }));
      await fetchQuestions();
    } catch (err) {
      console.error('Failed to answer question:', err);
    } finally {
      setSubmitting(null);
    }
  };

  const handleSkip = async (questionId: string) => {
    setSubmitting(questionId);
    try {
      const response = await fetch(`/api/projects/${projectId}/questions/${questionId}/skip`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error('Failed to skip question');
      await fetchQuestions();
    } catch (err) {
      console.error('Failed to skip question:', err);
    } finally {
      setSubmitting(null);
    }
  };

  const pendingQuestions = questions.filter((q) => q.status === 'pending');
  const answeredQuestions = questions.filter((q) => q.status === 'answered' || q.status === 'skipped');

  if (isLoading) return null;
  if (questions.length === 0) return null;

  return (
    <Card className={pendingQuestions.some((q) => q.isBlocking) ? 'border-orange-500/50' : ''}>
      <CardHeader>
        <div className="flex items-center gap-2">
          <MessageCircleQuestion className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="text-base">
            PM Questions
            {pendingQuestions.length > 0 && (
              <span className="ml-2 inline-flex items-center rounded-full bg-orange-500/10 px-2 py-0.5 text-xs font-medium text-orange-600 dark:text-orange-400">
                {pendingQuestions.length} pending
              </span>
            )}
          </CardTitle>
        </div>
        {pendingQuestions.some((q) => q.isBlocking) && (
          <div className="flex items-center gap-1.5 text-sm text-orange-600 dark:text-orange-400">
            <AlertTriangle className="h-4 w-4" />
            Execution is paused until blocking questions are answered
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Pending questions */}
        {pendingQuestions.map((q) => (
          <div
            key={q.id}
            className={`p-3 rounded-md border ${q.isBlocking ? 'border-orange-500/30 bg-orange-500/5' : 'bg-muted/30'}`}
          >
            <div className="flex items-start gap-2 mb-2">
              <div className="flex-1">
                <p className="text-sm font-medium">{q.question}</p>
                {q.context && (
                  <p className="text-xs text-muted-foreground mt-1">{q.context}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={`text-xs px-1.5 py-0.5 rounded ${
                  q.questionType === 'secret' ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400' :
                  q.questionType === 'config' ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400' :
                  'bg-gray-500/10 text-gray-600 dark:text-gray-400'
                }`}>
                  {q.questionType}
                </span>
                {q.isBlocking && (
                  <span className="text-xs bg-orange-500/10 text-orange-600 dark:text-orange-400 px-1.5 py-0.5 rounded">
                    blocking
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                type={q.questionType === 'secret' ? 'password' : 'text'}
                placeholder={q.secretKey ? `Enter ${q.secretKey}` : 'Type your answer...'}
                value={answers[q.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                className="text-sm"
              />
              <Button
                size="sm"
                onClick={() => handleAnswer(q.id)}
                disabled={!answers[q.id] || submitting === q.id}
              >
                {submitting === q.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
              {!q.isBlocking && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleSkip(q.id)}
                  disabled={submitting === q.id}
                >
                  <SkipForward className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        ))}

        {/* Answered questions (collapsed) */}
        {answeredQuestions.length > 0 && (
          <div className="pt-2 border-t">
            <p className="text-xs text-muted-foreground mb-2">{answeredQuestions.length} answered</p>
            {answeredQuestions.slice(0, 3).map((q) => (
              <div key={q.id} className="text-xs text-muted-foreground py-1 flex items-center gap-2">
                <span className="text-green-500">&#10003;</span>
                <span className="truncate">{q.question}</span>
                {q.status === 'skipped' && <span className="text-orange-500">(skipped)</span>}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
