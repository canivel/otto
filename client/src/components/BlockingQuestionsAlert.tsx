/**
 * Blocking Questions Alert
 * Displays an alert banner when there are pending PM questions that need user input
 */

import { useState, useEffect, useCallback } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Key,
  Settings,
  HelpCircle,
  CheckCircle,
  Loader2,
} from 'lucide-react'
import { toast } from 'sonner'
import { getProjectQuestions, answerQuestion, type PmQuestion } from '@/lib/api'

interface BlockingQuestionsAlertProps {
  projectId: string
  onQuestionAnswered?: () => void
}

function getQuestionIcon(type: PmQuestion['questionType']) {
  switch (type) {
    case 'secret':
      return <Key className="h-4 w-4" />
    case 'config':
      return <Settings className="h-4 w-4" />
    case 'clarification':
    case 'approval':
    default:
      return <HelpCircle className="h-4 w-4" />
  }
}

function getQuestionTypeBadge(type: PmQuestion['questionType']) {
  switch (type) {
    case 'secret':
      return <Badge variant="destructive" className="text-xs">API Key</Badge>
    case 'config':
      return <Badge variant="warning" className="text-xs">Config</Badge>
    case 'clarification':
      return <Badge variant="secondary" className="text-xs">Clarification</Badge>
    case 'approval':
      return <Badge variant="outline" className="text-xs">Approval</Badge>
    default:
      return null
  }
}

function QuestionItem({
  question,
  projectId,
  onAnswered,
}: {
  question: PmQuestion
  projectId: string
  onAnswered: () => void
}) {
  const [answer, setAnswer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async () => {
    if (!answer.trim()) return

    setIsSubmitting(true)
    try {
      await answerQuestion(projectId, question.id, answer.trim())
      toast.success('Answer submitted', {
        description: question.questionType === 'secret'
          ? 'Secret saved securely'
          : 'Your response has been recorded',
      })
      setAnswer('')
      onAnswered()
    } catch (error) {
      console.error('Failed to answer question:', error)
      toast.error('Failed to submit answer', {
        description: 'Please try again.',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 p-3 bg-background rounded-lg border">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 text-orange-600">
          {getQuestionIcon(question.questionType)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {getQuestionTypeBadge(question.questionType)}
            {question.isBlocking && (
              <Badge variant="destructive" className="text-xs">Blocking</Badge>
            )}
          </div>
          <p className="mt-1 text-sm font-medium">{question.question}</p>
          {question.context && (
            <p className="mt-1 text-xs text-muted-foreground">{question.context}</p>
          )}
        </div>
      </div>

      <div className="flex gap-2 mt-2">
        <Input
          type={question.questionType === 'secret' ? 'password' : 'text'}
          placeholder={
            question.questionType === 'secret'
              ? 'Enter API key or secret...'
              : 'Enter your response...'
          }
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && answer.trim()) {
              handleSubmit()
            }
          }}
          className="flex-1"
          disabled={isSubmitting}
        />
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={!answer.trim() || isSubmitting}
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle className="h-4 w-4" />
          )}
          <span className="ml-1 sr-only sm:not-sr-only">Submit</span>
        </Button>
      </div>
    </div>
  )
}

export function BlockingQuestionsAlert({
  projectId,
  onQuestionAnswered,
}: BlockingQuestionsAlertProps) {
  const [questions, setQuestions] = useState<PmQuestion[]>([])
  const [isOpen, setIsOpen] = useState(true)
  const [isLoading, setIsLoading] = useState(true)

  const fetchQuestions = useCallback(async () => {
    try {
      const qs = await getProjectQuestions(projectId)
      // Only show pending questions
      const pending = qs.filter(q => q.status === 'pending')
      setQuestions(pending)
    } catch (error) {
      console.error('Failed to fetch questions:', error)
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchQuestions()
    // Poll every 10 seconds
    const interval = setInterval(fetchQuestions, 10000)
    return () => clearInterval(interval)
  }, [fetchQuestions])

  const handleAnswered = () => {
    fetchQuestions()
    if (onQuestionAnswered) {
      onQuestionAnswered()
    }
  }

  // Don't render if no questions or still loading
  if (isLoading || questions.length === 0) {
    return null
  }

  const blockingCount = questions.filter(q => q.isBlocking).length

  return (
    <Alert className="bg-orange-50 border-orange-200 dark:bg-orange-950/30 dark:border-orange-800">
      <AlertTriangle className="h-4 w-4 text-orange-600" />
      <AlertTitle className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          PM Agent needs your input
          <Badge variant="destructive" className="text-xs">
            {questions.length} question{questions.length !== 1 ? 's' : ''}
          </Badge>
          {blockingCount > 0 && (
            <Badge variant="warning" className="text-xs">
              {blockingCount} blocking
            </Badge>
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setIsOpen(!isOpen)}
        >
          {isOpen ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </Button>
      </AlertTitle>
      {isOpen && (
        <AlertDescription className="mt-3">
          <div className="space-y-3">
            {questions.map((q) => (
              <QuestionItem
                key={q.id}
                question={q}
                projectId={projectId}
                onAnswered={handleAnswered}
              />
            ))}
          </div>
        </AlertDescription>
      )}
    </Alert>
  )
}
