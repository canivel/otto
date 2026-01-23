/**
 * File Browser Component
 * Browse and preview project files from GitHub repository
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import Editor from '@monaco-editor/react'
import { api, ApiError } from '@/lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  FolderOpen,
  File,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  Image,
  FileCode,
  FileText,
  Download,
  Home,
  RefreshCw,
  Loader2,
} from 'lucide-react'

// Types
interface FileNode {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number
  sha: string
}

interface FileContent {
  path: string
  name: string
  size: number
  encoding: 'utf-8' | 'base64'
  content: string
  sha: string
  isBinary: boolean
  contentType: string
}

interface FilesResponse {
  path: string
  files: FileNode[]
}

interface FileContentResponse {
  file: FileContent
}

// Language mapping for Monaco editor
function getLanguageFromPath(path: string): string {
  const ext = path.toLowerCase().substring(path.lastIndexOf('.'))
  const languageMap: Record<string, string> = {
    '.js': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.mts': 'typescript',
    '.cts': 'typescript',
    '.json': 'json',
    '.html': 'html',
    '.htm': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.sass': 'scss',
    '.less': 'less',
    '.md': 'markdown',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.xml': 'xml',
    '.py': 'python',
    '.rb': 'ruby',
    '.go': 'go',
    '.rs': 'rust',
    '.java': 'java',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.hpp': 'cpp',
    '.cc': 'cpp',
    '.sh': 'shell',
    '.bash': 'shell',
    '.zsh': 'shell',
    '.sql': 'sql',
    '.graphql': 'graphql',
    '.gql': 'graphql',
    '.vue': 'html',
    '.svelte': 'html',
    '.php': 'php',
    '.swift': 'swift',
    '.kt': 'kotlin',
    '.kts': 'kotlin',
    '.dockerfile': 'dockerfile',
    '.toml': 'toml',
    '.ini': 'ini',
    '.env': 'ini',
  }
  // Handle Dockerfile without extension
  if (path.toLowerCase().endsWith('dockerfile')) return 'dockerfile'
  return languageMap[ext] || 'plaintext'
}

// Get file icon based on type and extension
function getFileIcon(node: FileNode) {
  if (node.type === 'directory') {
    return <FolderOpen className="h-4 w-4 text-blue-500" />
  }

  const ext = node.name.toLowerCase().substring(node.name.lastIndexOf('.'))
  const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp']
  const codeExts = ['.js', '.ts', '.tsx', '.jsx', '.py', '.rb', '.go', '.rs', '.java', '.c', '.cpp', '.h']

  if (imageExts.includes(ext)) {
    return <Image className="h-4 w-4 text-purple-500" />
  }
  if (codeExts.includes(ext)) {
    return <FileCode className="h-4 w-4 text-green-500" />
  }
  if (ext === '.md' || ext === '.txt') {
    return <FileText className="h-4 w-4 text-gray-500" />
  }
  return <File className="h-4 w-4 text-gray-400" />
}

// Format file size
function formatFileSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Check if file is an image
function isImageFile(contentType: string): boolean {
  return contentType.startsWith('image/')
}

// Props
interface FileBrowserProps {
  projectId: string
}

// Tree item component
function TreeItem({
  node,
  isExpanded,
  onToggle,
  onSelect,
  isSelected,
  depth = 0,
}: {
  node: FileNode
  isExpanded: boolean
  onToggle: (path: string) => void
  onSelect: (node: FileNode) => void
  isSelected: boolean
  depth?: number
}) {
  const isDirectory = node.type === 'directory'

  return (
    <div
      className={`flex items-center gap-1 py-1 px-2 cursor-pointer hover:bg-muted/50 rounded-sm ${
        isSelected ? 'bg-primary/10' : ''
      }`}
      style={{ paddingLeft: `${depth * 16 + 8}px` }}
      onClick={() => {
        if (isDirectory) {
          onToggle(node.path)
        }
        onSelect(node)
      }}
    >
      {isDirectory ? (
        <span className="w-4 h-4 flex items-center justify-center">
          {isExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </span>
      ) : (
        <span className="w-4" />
      )}
      {getFileIcon(node)}
      <span className="flex-1 truncate text-sm">{node.name}</span>
      {node.size !== undefined && node.type === 'file' && (
        <span className="text-xs text-muted-foreground ml-2">
          {formatFileSize(node.size)}
        </span>
      )}
    </div>
  )
}

export function FileBrowser({ projectId }: FileBrowserProps) {
  // State
  const [currentPath, setCurrentPath] = useState('')
  const [files, setFiles] = useState<FileNode[]>([])
  const [isLoadingFiles, setIsLoadingFiles] = useState(true)
  const [filesError, setFilesError] = useState<string | null>(null)

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set(['']))
  const [childrenCache, setChildrenCache] = useState<Record<string, FileNode[]>>({})

  const [selectedNode, setSelectedNode] = useState<FileNode | null>(null)
  const [fileContent, setFileContent] = useState<FileContent | null>(null)
  const [isLoadingContent, setIsLoadingContent] = useState(false)
  const [contentError, setContentError] = useState<string | null>(null)

  // Fetch files for a path
  const fetchFiles = useCallback(async (path: string) => {
    setIsLoadingFiles(true)
    setFilesError(null)

    try {
      const encodedPath = encodeURIComponent(path)
      const data = await api.get<FilesResponse>(
        `/api/projects/${projectId}/files${path ? `?path=${encodedPath}` : ''}`
      )

      if (path === '') {
        setFiles(data.files)
      }

      // Cache children
      setChildrenCache(prev => ({
        ...prev,
        [path]: data.files,
      }))
    } catch (err) {
      console.error('Failed to fetch files:', err)
      if (err instanceof ApiError) {
        if (err.status === 400 && err.message.includes('not connected')) {
          setFilesError('This project is not connected to a GitHub repository')
        } else if (err.status === 404) {
          setFilesError('Path not found in repository')
        } else {
          setFilesError(err.message || 'Failed to load files')
        }
      } else {
        setFilesError('Failed to load files')
      }
    } finally {
      setIsLoadingFiles(false)
    }
  }, [projectId])

  // Fetch file content
  const fetchFileContent = useCallback(async (path: string) => {
    setIsLoadingContent(true)
    setContentError(null)
    setFileContent(null)

    try {
      const encodedPath = encodeURIComponent(path)
      const data = await api.get<FileContentResponse>(
        `/api/projects/${projectId}/files/content?path=${encodedPath}`
      )
      setFileContent(data.file)
    } catch (err) {
      console.error('Failed to fetch file content:', err)
      if (err instanceof ApiError) {
        setContentError(err.message || 'Failed to load file content')
      } else {
        setContentError('Failed to load file content')
      }
    } finally {
      setIsLoadingContent(false)
    }
  }, [projectId])

  // Handle toggle directory
  const handleToggle = useCallback(async (path: string) => {
    const newExpanded = new Set(expandedPaths)

    if (newExpanded.has(path)) {
      newExpanded.delete(path)
    } else {
      newExpanded.add(path)
      // Fetch children if not cached
      if (!childrenCache[path]) {
        await fetchFiles(path)
      }
    }

    setExpandedPaths(newExpanded)
  }, [expandedPaths, childrenCache, fetchFiles])

  // Handle select node
  const handleSelect = useCallback((node: FileNode) => {
    setSelectedNode(node)

    if (node.type === 'file') {
      fetchFileContent(node.path)
    } else {
      // Clear content when selecting a directory
      setFileContent(null)
      setContentError(null)
    }
  }, [fetchFileContent])

  // Navigate via breadcrumb
  const navigateTo = useCallback(async (path: string) => {
    setCurrentPath(path)
    await fetchFiles(path)
    setSelectedNode(null)
    setFileContent(null)
    setContentError(null)
  }, [fetchFiles])

  // Handle download
  const handleDownload = useCallback(() => {
    if (!fileContent) return

    const blob = fileContent.encoding === 'base64'
      ? new Blob([Uint8Array.from(atob(fileContent.content), c => c.charCodeAt(0))], { type: fileContent.contentType })
      : new Blob([fileContent.content], { type: fileContent.contentType })

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileContent.name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [fileContent])

  // Build flat tree from cached children
  const flatTree = useMemo(() => {
    const result: { node: FileNode; depth: number }[] = []

    const buildTree = (nodes: FileNode[], depth: number) => {
      for (const node of nodes) {
        result.push({ node, depth })
        if (node.type === 'directory' && expandedPaths.has(node.path)) {
          const children = childrenCache[node.path]
          if (children) {
            buildTree(children, depth + 1)
          }
        }
      }
    }

    buildTree(files, 0)
    return result
  }, [files, expandedPaths, childrenCache])

  // Build breadcrumb parts
  const breadcrumbParts = useMemo(() => {
    if (!currentPath) return []
    return currentPath.split('/').filter(Boolean)
  }, [currentPath])

  // Initial load
  useEffect(() => {
    fetchFiles('')
  }, [fetchFiles])

  // Render file preview
  const renderPreview = () => {
    if (!selectedNode) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
          <FileText className="h-12 w-12 mb-4" />
          <p>Select a file to preview</p>
        </div>
      )
    }

    if (selectedNode.type === 'directory') {
      return (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
          <FolderOpen className="h-12 w-12 mb-4" />
          <p>Select a file to preview</p>
          <p className="text-sm mt-2">
            Viewing directory: <code className="bg-muted px-1 rounded">{selectedNode.path}</code>
          </p>
        </div>
      )
    }

    if (isLoadingContent) {
      return (
        <div className="flex items-center justify-center h-full">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      )
    }

    if (contentError) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive">
          <AlertCircle className="h-12 w-12 mb-4" />
          <p>{contentError}</p>
        </div>
      )
    }

    if (!fileContent) {
      return null
    }

    // Binary file - show download option
    if (fileContent.isBinary) {
      return (
        <div className="flex flex-col items-center justify-center h-full">
          <File className="h-16 w-16 mb-4 text-muted-foreground" />
          <p className="text-lg font-medium">{fileContent.name}</p>
          <p className="text-sm text-muted-foreground mt-1">
            {formatFileSize(fileContent.size)} - Binary file
          </p>
          <Button className="mt-4" onClick={handleDownload}>
            <Download className="mr-2 h-4 w-4" />
            Download
          </Button>
        </div>
      )
    }

    // Image preview
    if (isImageFile(fileContent.contentType)) {
      const imageUrl = fileContent.encoding === 'base64'
        ? `data:${fileContent.contentType};base64,${fileContent.content}`
        : URL.createObjectURL(new Blob([fileContent.content], { type: fileContent.contentType }))

      return (
        <div className="flex flex-col items-center justify-center h-full p-4">
          <img
            src={imageUrl}
            alt={fileContent.name}
            className="max-w-full max-h-[500px] object-contain rounded-lg shadow-md"
          />
          <div className="mt-4 text-center">
            <p className="font-medium">{fileContent.name}</p>
            <p className="text-sm text-muted-foreground">{formatFileSize(fileContent.size)}</p>
          </div>
          <Button variant="outline" className="mt-4" onClick={handleDownload}>
            <Download className="mr-2 h-4 w-4" />
            Download
          </Button>
        </div>
      )
    }

    // Code/text preview with syntax highlighting
    const language = getLanguageFromPath(fileContent.path)

    return (
      <div className="h-full flex flex-col">
        <div className="flex items-center justify-between p-2 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            {getFileIcon(selectedNode)}
            <span className="font-medium text-sm">{fileContent.name}</span>
            <span className="text-xs text-muted-foreground">
              {formatFileSize(fileContent.size)}
            </span>
          </div>
          <Button variant="ghost" size="sm" onClick={handleDownload}>
            <Download className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-hidden">
          <Editor
            height="100%"
            language={language}
            value={fileContent.content}
            theme="vs-dark"
            options={{
              readOnly: true,
              minimap: { enabled: false },
              fontSize: 13,
              lineNumbers: 'on',
              folding: true,
              automaticLayout: true,
              scrollBeyondLastLine: false,
              wordWrap: 'on',
              renderWhitespace: 'selection',
            }}
          />
        </div>
      </div>
    )
  }

  // Loading state
  if (isLoadingFiles && files.length === 0) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  // Error state
  if (filesError && files.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h3 className="mt-4 text-lg font-medium">Failed to Load Files</h3>
          <p className="mt-2 text-muted-foreground">{filesError}</p>
          <Button variant="outline" onClick={() => fetchFiles('')} className="mt-4">
            <RefreshCw className="mr-2 h-4 w-4" />
            Try Again
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <FolderOpen className="h-5 w-5" />
              File Browser
            </CardTitle>
            <CardDescription>
              Browse files from the repository
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fetchFiles(currentPath)}
            disabled={isLoadingFiles}
          >
            <RefreshCw className={`h-4 w-4 ${isLoadingFiles ? 'animate-spin' : ''}`} />
          </Button>
        </div>
        {/* Breadcrumb */}
        <div className="flex items-center gap-1 mt-2 text-sm">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2"
            onClick={() => navigateTo('')}
          >
            <Home className="h-3 w-3" />
          </Button>
          {breadcrumbParts.map((part, index) => {
            const path = breadcrumbParts.slice(0, index + 1).join('/')
            return (
              <div key={path} className="flex items-center">
                <ChevronRight className="h-3 w-3 text-muted-foreground" />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2"
                  onClick={() => navigateTo(path)}
                >
                  {part}
                </Button>
              </div>
            )
          })}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex border-t" style={{ height: '600px' }}>
          {/* File tree */}
          <div className="w-1/3 border-r overflow-auto">
            <div className="py-1">
              {flatTree.map(({ node, depth }) => (
                <TreeItem
                  key={node.path}
                  node={node}
                  depth={depth}
                  isExpanded={expandedPaths.has(node.path)}
                  isSelected={selectedNode?.path === node.path}
                  onToggle={handleToggle}
                  onSelect={handleSelect}
                />
              ))}
              {flatTree.length === 0 && !isLoadingFiles && (
                <div className="p-4 text-center text-muted-foreground">
                  No files found
                </div>
              )}
              {isLoadingFiles && flatTree.length > 0 && (
                <div className="p-2 flex items-center justify-center">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                </div>
              )}
            </div>
          </div>
          {/* Preview pane */}
          <div className="flex-1 overflow-hidden">
            {renderPreview()}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
