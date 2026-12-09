import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
    "inline-flex items-center justify-center whitespace-nowrap workspace-button font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 ",
    {
        variants: {
            variant: {
                default: "bg-primary text-primary-foreground hover:bg-primary-hover",
                destructive:
                    "bg-destructive text-destructive-foreground hover:bg-destructive/90",
                success:
                    "bg-success text-success-foreground hover:bg-success/90",
                warning:
                    "bg-warning text-warning-foreground hover:bg-warning/90",
                outline:
                    "border-2 border-input bg-background hover:bg-accent hover:text-accent-foreground",
                secondary:
                    "bg-secondary text-secondary-foreground hover:bg-secondary/80",
                ghost: "hover:bg-accent hover:text-accent-foreground shadow-none hover:shadow-none",
                link: "text-primary-text underline-offset-4 hover:underline shadow-none hover:shadow-none",
                gradient: "bg-primary text-primary-foreground hover:bg-primary-hover",
            },
            size: {
                default: "min-h-11 px-4 py-2",
                sm: "min-h-9 px-3",
                lg: "min-h-12 px-6 text-base",
                icon: "h-10 w-10",
                "list-icon": "h-6 w-8 shrink-0",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    }
)

export interface ButtonProps
    extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> { }

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant, size, ...props }, ref) => {
        return (
            <button
                className={cn(buttonVariants({ variant, size, className }))}
                ref={ref}
                {...props}
            />
        )
    }
)
Button.displayName = "Button"

export { Button, buttonVariants }
